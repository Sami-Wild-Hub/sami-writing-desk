// Render a book's outline and foreshadow table as Markdown files the author's GPT can read whole by path.
// The views live outside outline/<slug> so their commits never change the tree the sync compares.
import { validateData, validatePlan, CATEGORIES } from '../../src/lib/views/outline/validation.js';
import { cardText } from '../../src/lib/views/outline/model.js';
import { validateForeshadow, sortById } from '../../src/lib/views/foreshadow/model.js';

export const viewDir = slug => `outline-gpt/${slug}`;
const CATEGORY_TITLE = { past: 'Past（T0 之前实际发生）', current: 'Current（T0 之后实际发生）', combined: 'Combined（跨时间层）' };
const READ_ONLY = '只读视图：由大纲同步程序从网站维护的数据生成，不要手改；改动在写作台网站上做。';

// Throws when the documents are not a valid v7 outline (and schema-1 foreshadow table, when present).
export function parseDocuments({ plot, plan, foreshadow }) {
  const data = JSON.parse(plot), placements = JSON.parse(plan), table = foreshadow == null ? null : JSON.parse(foreshadow);
  validateData(data); validatePlan(data, placements);
  if (table) validateForeshadow(table);
  return { data, placements, table };
}

function context(data, placements) {
  const rank = name => data.participant_order.indexOf(name);
  const beatIndex = Object.fromEntries(data.beats.map((b, i) => [b.beat_id, i]));
  const placed = [...placements.placements].sort((a, b) => beatIndex[a.beat_id] - beatIndex[b.beat_id] || a.order - b.order);
  const reveal = Object.fromEntries(data.beats.map(b => [b.beat_id, placed.filter(p => p.beat_id === b.beat_id).map(p => p.unit_id)]));
  return {
    units: Object.fromEntries(data.plot_units.map(u => [u.unit_id, u])),
    beats: Object.fromEntries(data.beats.map(b => [b.beat_id, b])),
    placedIn: Object.fromEntries(placed.map(p => [p.unit_id, p.beat_id])),
    reveal,
    parts: line => [...line.participants].sort((a, b) => rank(a) - rank(b)).join(' × '),
  };
}

const beatLabel = b => `Part ${b.act} · Beat ${b.beat}${b.title ? `：${b.title}` : ''}`;
const linePath = (slug, id) => `${viewDir(slug)}/lines/${id}.md`;

function cardBlock(ctx, id) {
  const u = ctx.units[id], beat = ctx.placedIn[id];
  const where = beat ? `${beat} 第 ${ctx.reveal[beat].indexOf(id) + 1}/${ctx.reveal[beat].length} 位` : '未入 Beat';
  const out = [`### ${id} · ${u.status || 'UNMARKED'} · ${where}`, '', cardText(u)];
  if (u.details?.length) out.push('', ...u.details.map(d => `- ${d}`));
  if (u.source_refs) out.push('', `出处：${u.source_refs}`);
  return out.join('\n');
}

function lineView(ctx, line) {
  const out = [`# ${line.id} ${line.title}`, '', `参与者：${ctx.parts(line)}（标志性参与者：${line.lead_participant}）`, '', READ_ONLY,
    '卡片按本栏时间顺序排列；标题行是 卡 ID · 状态 · 所在 Beat 与拍内揭示顺序。'];
  for (const c of CATEGORIES) {
    const ids = line.time_order[c];
    out.push('', `## ${CATEGORY_TITLE[c]}`, '');
    out.push(ids.length ? ids.map(id => cardBlock(ctx, id)).join('\n\n') : '（无）');
  }
  return out.join('\n') + '\n';
}

function lineTable(ctx, slug, data) {
  const sections = data.participant_order.map(name => [name, data.storyline_groups.filter(g => g.lead_participant === name)]).filter(([, lines]) => lines.length);
  return sections.flatMap(([name, lines]) => [`### ${name}`, '', '| ID | 标题 | 参与者 | Past / Current / Combined | 文件 |', '|---|---|---|---|---|',
    ...lines.map(g => `| ${g.id} | ${g.title} | ${ctx.parts(g)} | ${CATEGORIES.map(c => g.time_order[c].length).join(' / ')} | \`${linePath(slug, g.id)}\` |`), '']);
}

function beatSection(ctx, data, placements) {
  return data.beats.flatMap(b => {
    const ids = ctx.reveal[b.beat_id], note = placements.beat_notes[b.beat_id];
    return [`### ${b.beat_id} ${beatLabel(b)}`, '',
      ids.length ? `揭示顺序（${ids.length} 张）：${ids.map(id => `${id}（${ctx.units[id].storyline_group_id}）`).join('、')}` : '尚无卡片入此 Beat。',
      ...(note ? ['', `备注：${note}`] : []), ''];
  });
}

function foreshadowSummary(slug, table) {
  if (!table) return ['本书没有伏笔表。'];
  const counts = {};
  for (const row of table.rows) { const s = row.author['是否已收'] || '未收'; counts[s] = (counts[s] ?? 0) + 1; }
  return [`\`${viewDir(slug)}/foreshadow.md\`：作者手录的伏笔表，共 ${table.rows.length} 行（${Object.entries(counts).map(([s, n]) => `${s} ${n}`).join('、')}）。`,
    '它与 NKB 从正文整理的读者伏笔是两份不同资料。'];
}

function indexView(slug, ctx, { data, placements, table }) {
  const visible = data.storyline_groups.reduce((n, g) => n + CATEGORIES.reduce((m, c) => m + g.time_order[c].length, 0), 0);
  return [`# ${slug}：大纲与伏笔表`, '', READ_ONLY,
    '`WRITTEN` = 正文已写；`PLANNED` = 计划，尚未发生在正文里；`UNMARKED` = 未标状态，按未写看待。',
    '`Past` / `Current` 指事件实际发生在 T0 之前 / 之后，与正文在哪一章讲述无关。',
    `共 ${data.storyline_groups.length} 条故事线、${visible} 张卡，${placements.placements.length} 张已排入 Beat。`,
    '', '## 故事线', '', '按标志性参与者分组；每条线一个文件，内含该线全部卡片。', '', ...lineTable(ctx, slug, data),
    '## Beat', '', ...beatSection(ctx, data, placements),
    '## 伏笔表', '', ...foreshadowSummary(slug, table)].join('\n') + '\n';
}

function foreshadowView(slug, table) {
  const headers = table.columns.map(c => c.header);
  const rows = sortById(table.rows).map(row => {
    const cells = headers.filter(h => h !== '伏笔ID' && row.author[h].trim()).map(h => `- ${h}：${row.author[h].trim().replace(/\n/g, '\n  ')}`);
    return [`## ${row.author['伏笔ID']?.trim() || '（无 ID）'}`, '', ...cells].join('\n');
  });
  return [`# ${slug}：伏笔表`, '', READ_ONLY, `作者手录的伏笔表，按伏笔ID排列，每行的标题是伏笔ID；格子依次为 ${headers.filter(h => h !== '伏笔ID').join('、')}。空格子省略；没有「是否已收」即未收。`,
    '', ...rows.map(r => r + '\n')].join('\n');
}

// Maps paths relative to viewDir(slug) to Markdown text.
export function gptViews(slug, documents) {
  const parsed = parseDocuments(documents), ctx = context(parsed.data, parsed.placements);
  const files = { 'INDEX.md': indexView(slug, ctx, parsed) };
  for (const line of parsed.data.storyline_groups) files[`lines/${line.id}.md`] = lineView(ctx, line);
  if (parsed.table) files['foreshadow.md'] = foreshadowView(slug, parsed.table);
  return files;
}
