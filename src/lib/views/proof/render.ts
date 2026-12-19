// HTML for 校稿台: the history list, a record's live status (Drive fetch, ① manuscript,
// ② open) and the proof view — draft paragraphs on the left, each item (quote first, tagged
// ① or ②) beside its paragraph on the right, the quote marked in the text. Phones get the
// items as a list above the text instead.
import { esc } from '../../archive/ui.ts';
import { paraNumber, type Para } from './paragraphs.ts';
import { readStoredReport, placeItems, type PlacedItem, type ReportItem, type ReportResult } from './report.ts';
import { checksOf, ENDED, reportsOf, type KbSyncState, type ProofRecord, type ProofReport, type Status, type Step } from './store.ts';
import { KINDS, LEVELS, SCOPE_LABEL, displayTitle, recheckSources, scopeOf, type Check } from './task.ts';
import { isModelId, MODELS, modelConfig } from './models.ts';
import { sentenceDiff } from './diff.ts';
import { replacement } from './edit.ts';

export type Filter = 'all' | Check;
export type KindFilter = 'all' | (typeof KINDS)[number];
export const MARK: Partial<Record<Check, string>> = { manuscript: '①' };
export const NAME: Record<string, string> = {
  manuscript: '对照正文',
  open: 'GPT chat',
  terra: 'Terra 6.1 max',
  ...Object.fromEntries(MODELS.map((model) => [model.id, model.label])),
};
export const checkLabel = (check: Check) => check === 'manuscript' ? '① 对照正文' : NAME[check] ?? check;
const about = (check: Check | 'fetch') => check === 'fetch' ? '本机 Luna 用 Google Drive 只读查找这一章' :
  check === 'manuscript' ? '本机 Luna 对照资料库里的已写正文' : (check === 'open' || (modelConfig(check)?.transport as string | undefined) === 'gpt') ? 'ChatGPT 读 Novel Archivist 资料库' : '本机 CLI 读 KB 只读副本';
const STATUS: Record<Status, string> = { queued: '排队', sending: '发送中', sent: '已发送', done: '完成', failed: '失败' };

export const when = (ms: number) => new Date(ms).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
const badge = (status: Status) => `<span class="pst st-${status}">${STATUS[status]}</span>`;

export function kbSyncHtml({ kb, pending }: KbSyncState, requesting = false) {
  const syncing = requesting || pending || kb?.status === 'syncing';
  const chapter = kb?.chapter != null ? `C${kb.chapter}` : '未知';
  const syncedAt = kb?.updatedAt ? when(kb.updatedAt) : '';
  const pill = syncing
    ? '<span class="pst st-sent">同步中</span>'
    : kb?.status === 'ok'
      ? '<span class="pst st-done">成功</span>'
      : kb?.status === 'failed'
        ? '<span class="pst st-failed">失败</span>'
        : '<span class="pst">未同步</span>';
  const summary = kb || syncing
    ? `KB 最新：<b>${esc(chapter)}</b>${syncedAt ? ` · 最近同步 ${esc(syncedAt)}` : ''}${syncing ? ' · 正在同步…' : ''}`
    : 'KB 尚未同步记录';
  const error = !syncing && kb?.status === 'failed' && kb.error
    ? `<p class="perr" role="alert">${esc(kb.error)}</p>`
    : '';
  return `<div class="pkb-row">${pill}<span class="pkb-meta">${summary}</span><span class="sp"></span>` +
    `<button type="button" class="btn small" data-kb-pull${syncing ? ' disabled' : ''}>${syncing ? '同步中…' : '拉取最新'}</button></div>${error}`;
}

/** The record's check scope beside its title: legacy 不验语病, 只查文字, or 查所有 on a recheck. */
export function scopeNote(record: Pick<ProofRecord, 'title' | 'skipProse'>) {
  if (record.skipProse) return '不验语病';
  const scope = scopeOf(record.title);
  return scope === 'text' || recheckSources(record.title).length ? SCOPE_LABEL[scope] : '';
}

export function historyHtml(records: ProofRecord[], current: string, href: (id: string) => string) {
  if (!records.length) return '<p class="muted hist-empty">还没有校稿记录。</p>';
  return records.map((r) => `<a class="navlink hist" href="${esc(href(r.id))}" data-novel-view="proof" data-id="${esc(r.id)}"${r.id === current ? ' aria-current="page"' : ''}>` +
    `<span><b>${esc(displayTitle(r.title))}</b><small>${esc(when(r.createdAt))} · ${STATUS[r.status] ?? r.status}${scopeNote(r) ? ` · ${scopeNote(r)}` : ''}</small></span></a>`).join('');
}

/** A stored report read again from its raw text (the raw text is what counts). */
export const readReport = (report: ProofReport, record: ProofRecord): ReportResult => {
  return readStoredReport(report.report, record, report.parsed);
};

function stepHtml(name: string, about: string, step: Step, resend: Check | '') {
  const link = step.chat ? `<a href="${esc(step.chat)}" target="_blank" rel="noopener">打开对话 ↗</a>` : '';
  const job = step.job ? `<code title="Luna 任务号">${esc(step.job)}</code>` : '';
  const again = resend && ENDED.includes(step.status) ? `<button type="button" class="btn small" data-resend="${resend}">重新发送</button>` : '';
  return `<li class="pstep" data-step="${esc(name)}">${badge(step.status)}<span class="pname"><b>${esc(name)}</b><small>${esc(about)}` +
    `${step.attempt && step.attempt > 1 ? ` · 第 ${step.attempt} 次` : ''}${step.at ? ` · ${esc(when(step.at))}` : ''}</small></span>` +
    `<span class="pref">${link}${job}</span>${again}` +
    `${step.waiting ? `<p class="pwait">${esc(step.waiting)}</p>` : ''}` +
    `${step.error ? `<p class="perr">${esc(step.error)}</p>` : ''}</li>`;
}

/** The record's progress: one line per step, with links, reasons and, once the record has
 * ended (the watcher is not working on it), resend buttons. */
export function statusHtml(record: ProofRecord) {
  const ended = ENDED.includes(record.status);
  const recheck = recheckSources(record.title).length > 0;
  const items: { name: string; about: string; step: Step; resend: Check | '' }[] = [
    ...(record.source === 'drive' && record.fetch
      ? [{ name: `取稿：${record.driveName ?? ''}`, about: about('fetch'), step: record.fetch, resend: '' as const }]
      : []),
    ...checksOf(record).map((c) => ({
      name: recheck ? `修改稿复校 · ${checkLabel(c)}` : checkLabel(c),
      about: recheck ? (scopeOf(record.title) === 'all' ? '查所有：完整 MC，旧报告去重' : '只查文字：机械错误、语病、错别字，旧报告去重') : about(c),
      step: record.checks[c]!,
      resend: ended && (isModelId(c) || c === 'manuscript') ? c : '' as const,
    })),
  ];
  const waiting = items.filter((item) => item.step.waiting);
  const waitBanner = waiting.length
    ? `<div class="pwait pwait-banner" role="alert"><b>⏳ 在排队，还没开始：</b><ul>${waiting.map((item) => `<li>${esc(item.name)}：${esc(item.step.waiting!)}</li>`).join('')}</ul></div>`
    : '';
  const headHint = record.status === 'done'
    ? '校验已完成。'
    : record.status === 'failed'
      ? '有一项没完成，见下面的原因。'
      : waiting.length
        ? '在排队等额度或资源，见上面的说明。'
        : '后台处理中，结果回来会自动显示。';
  const all = ended && checksOf(record).some((c) => isModelId(c) || c === 'manuscript') ? '<button type="button" class="btn" data-resend="">全部重新发送</button>' : '';
  return `<section class="pstatus" aria-label="校稿进度" aria-live="polite"><div class="pstatus-head">${badge(record.status)}` +
    `<span class="hint">${headHint}</span><span class="sp"></span>${all}</div>` +
    `${waitBanner}${record.error ? `<p class="perr" role="alert">${esc(record.error)}</p>` : ''}<ol>${items.map((item) => stepHtml(item.name, item.about, item.step, item.resend)).join('')}</ol></section>`;
}

type Tagged = ReportItem & { check: Check; key: string; accepted: boolean; disabled: string; recheck?: boolean };

function fixHtml(item: Tagged, at: number) {
  if (item.fix === undefined) return '';
  const diff = sentenceDiff(item.quote, item.fix).map(c => c.kind === 'same' ? esc(c.text)
    : `<${c.kind === 'add' ? 'ins' : 'del'}>${esc(c.text)}</${c.kind === 'add' ? 'ins' : 'del'}>`).join('');
  const invalid = item.kind === '已排除' || item.problems.some(p => p.startsWith('fix '));
  return `<div class="pfix"><p class="pfix-text"><b>建议</b>${diff}</p>` + (invalid ? '' :
    `<div class="pfix-tools"><button type="button" class="btn small" data-accept="${esc(item.key)}" data-at="${at}"${item.disabled ? ' disabled' : ''}>${item.accepted ? '撤销' : '接受'}</button>` +
    `${item.disabled ? `<span class="hint">${esc(item.disabled)}</span>` : ''}</div>`) + '</div>';
}

/** 上一条 / 下一条 under a card: the keys of its neighbours in reading order, if any. */
function navHtml(prev?: string, next?: string) {
  const go = (key: string | undefined, label: string, cls: string) => key ? `<button type="button" class="pgo ${cls}" data-go="${esc(key)}">${label}</button>` : '';
  return prev || next ? `<div class="pnav">${go(prev, '上一条', 'prev')}${go(next, '下一条', 'next')}</div>` : '';
}

function itemHtml({ item, at, range }: PlacedItem<Tagged>, index: number, placed: PlacedItem<Tagged>[]) {
  const level = item.level && (LEVELS as readonly string[]).includes(item.level) ? item.level : '';
  const off = item.unlocated ? '未定位' : at < 0 ? '没有这一段' : range ? '' : '未对上原文';
  return `<article class="pitem${item.kind === '已排除' ? ' cleared' : ''}${level ? ` lv-${level}` : ''}${off ? ' off' : ''}" data-key="${esc(item.key)}" data-check="${item.check}"${at >= 0 ? ` data-at="${at}"` : ''} tabindex="0">` +
    `<blockquote>${esc(item.quote || '（没有引文）')}</blockquote>` +
    `<div class="tags"><span class="src" title="${item.recheck ? '修改稿复校' : checkLabel(item.check)}">${item.recheck ? '复校 · ' + checkLabel(item.check) : checkLabel(item.check)}</span>${level ? `<span class="lv">${esc(level)}</span>` : ''}` +
    `${item.kind ? `<span class="pill">${esc(item.kind)}</span>` : ''}${item.para ? `<span class="pill">${esc(item.para)}</span>` : ''}${off ? `<span class="pill warn">${off}</span>` : ''}</div>` +
    fixHtml(item, at) +
    `<p class="issue">${item.fix === undefined ? '' : '<b>理由</b>'}${esc(item.issue)}</p>` +
    (item.suggestion ? `<p class="sugg"><b>${item.fix === undefined ? '建议' : '说明'}</b>${esc(item.suggestion)}</p>` : '') +
    (item.evidence.length ? `<p class="ev"><b>依据</b>${item.evidence.map((e) => `<code>${esc(e)}</code>`).join('')}</p>` : '') +
    (item.problems.length ? `<p class="prob">格式问题：${esc(item.problems.join('；'))}</p>` : '') +
    navHtml(placed[index - 1]?.item.key, placed[index + 1]?.item.key) + '</article>';
}

type QuoteMark = { range: [number, number]; item: Tagged };

/** Quotes sharing a range share a mark associated with every opinion on that sentence. */
function markedText(text: string, marks: QuoteMark[]) {
  let out = '';
  let pos = 0;
  for (const { range: [start, end], item } of [...marks].sort((a, b) => a.range[0] - b.range[0])) {
    if (start < pos) continue;
    const shared = marks.filter(m => m.range[0] === start && m.range[1] === end);
    const keys = shared.map(m => m.item.key);
    const muted = shared.every(m => m.item.kind === '已排除') ? ' class="cleared"' : '';
    out += `${esc(text.slice(pos, start))}<mark${muted} data-key="${esc(item.key)}" data-keys="${esc(JSON.stringify(keys))}">${esc(text.slice(start, end))}</mark>`;
    pos = end;
  }
  return out + esc(text.slice(pos));
}

/** The proof view for a draft and the placed items. */
export function proofHtml(paras: Para[], placed: PlacedItem<Tagged>[]) {
  const byPara = new Map<number, string[]>();
  const marks = new Map<number, QuoteMark[]>();
  // placed is in reading order (paragraph, then quote; orphans last), as both columns show it.
  const cards = placed.map(itemHtml);
  placed.forEach((p, i) => {
    byPara.set(p.at, [...byPara.get(p.at) ?? [], cards[i]]);
    if (p.range) marks.set(p.at, [...marks.get(p.at) ?? [], { range: p.range, item: p.item }]);
  });
  const rows = paras.map((para, at) => `<div class="prow${byPara.has(at) ? ' has' : ''}" id="pp-${para.n}" data-at="${at}">` +
    `<p class="ptext"><span class="pn" contenteditable="false">${para.label}</span><span class="pedit" contenteditable="plaintext-only" role="textbox" aria-label="${para.label} 正文" data-edit="${at}" spellcheck="false">${markedText(para.text, marks.get(at) ?? [])}</span></p>` +
    `<div class="pnotes">${(byPara.get(at) ?? []).join('')}</div></div>`);
  if (byPara.has(-1)) rows.push(`<div class="prow has orphan"><p class="ptext muted">这些反馈指的段落不在这份稿里：</p><div class="pnotes">${byPara.get(-1)!.join('')}</div></div>`);
  return `<div class="plist">${cards.join('')}</div><div class="pv">${rows.join('')}</div>`;
}

export function countsHtml(placed: PlacedItem<Tagged>[]) {
  if (!placed.length) return '<p class="pcount">没有报告项。</p>';
  const feedback = placed.filter(p => p.item.kind !== '已排除');
  const cleared = placed.length - feedback.length;
  const counts = LEVELS.map((level) => [level, feedback.filter((p) => p.item.level === level).length] as const).filter(([, n]) => n);
  const off = placed.filter((p) => !p.range).length;
  return `<p class="pcount">${feedback.length} 条反馈${cleared ? ` · 已排除 ${cleared}` : ''}` +
    counts.map(([level, n]) => ` · <span class="lv-${level}"><span class="lv">${level}</span> ${n}</span>`).join('') +
    `${off ? ` · <span class="warn">${off} 条未对上原文</span>` : ''}</p>`;
}

function attemptsHtml(record: ProofRecord, shown: Partial<Record<Check, ProofReport>>) {
  const rows = checksOf(record).map((c) => [c, reportsOf(record, c)] as const).filter(([, reports]) => reports.length > 1);
  return rows.map(([c, reports]) => `<div class="seg rtabs" role="group" aria-label="${checkLabel(c)} 的各次报告"><span class="seg-label">${esc(checkLabel(c))}</span>` +
    reports.map((r) => `<button type="button" data-report="${esc(r.id)}" aria-pressed="${r.id === shown[c]?.id}">第 ${r.attempt} 次 · ${esc(when(r.createdAt))}</button>`).join('') + '</div>').join('');
}

/** Each check's shown report (the chosen one, else the newest) read against the draft, filtered. */
export function resultHtml(paras: Para[], record: ProofRecord, chosen: Record<string, string>, filter: Filter, kind: KindFilter = 'all', accepted: Record<string, boolean> = {}) {
  if (!paras.length) return '<p class="muted pnote">新稿还没取到，取到后会显示在这里。</p>';
  const shown: Partial<Record<Check, ProofReport>> = {};
  const items: Tagged[] = [];
  const recheck = recheckSources(record.title).length > 0;
  const errors: string[] = [];
  for (const c of checksOf(record)) {
    const reports = reportsOf(record, c);
    const report = reports.find((r) => r.id === chosen[c]) ?? reports.at(-1);
    if (!report) continue;
    shown[c] = report;
    const read = readReport(report, record);
    if (read.ok) items.push(...read.report.items.map((item, index) => {
      const key = JSON.stringify([c, report.id, index]);
      return { ...item, check: c, key, recheck, accepted: !!accepted[key], disabled: item.fix === undefined ? ''
        : replacement(paras[paraNumber(item.para) - 1]?.text, item, !!accepted[key]).reason };
    }));
    else errors.push(`<div class="perr" role="alert"><b>${checkLabel(c)} 第 ${report.attempt} 次的回复读不出来：</b>${esc(read.error)}</div>` +
      `<details class="raw" data-report="${esc(report.id)}"><summary>${checkLabel(c)} 收到的原文</summary><pre>${esc(report.report)}</pre></details>`);
  }
  const tools = '<div class="pedit-tools"><span class="hint">可直接修改正文 · 改动仅存此浏览器</span><span class="sp"></span><button type="button" class="btn" data-reset-body>还原原稿</button><button type="button" class="btn primary" data-copy-body>复制正文</button></div>';
  if (!Object.keys(shown).length) return `${tools}<p class="muted pnote">结果回来后会自动显示在这里。下面是分好段的原文。</p>${proofHtml(paras, [])}`;
  const count = (f: Filter) => items.filter((i) => f === 'all' || i.check === f).length;
  const filters = `<div class="seg pfilter" role="group" aria-label="按模型筛选">${(['all', ...checksOf(record)] as Filter[]).map((f) =>
    `<button type="button" data-filter="${f}" aria-pressed="${f === filter}">${f === 'all' ? '全部' : checkLabel(f)} ${count(f)}</button>`).join('')}</div>`;
  const sourceItems = items.filter((i) => filter === 'all' || i.check === filter);
  const kinds = `<div class="seg pfilter" role="group" aria-label="按 Tag 筛选">${(['all', ...KINDS] as KindFilter[]).map((k) =>
    `<button type="button" data-kind="${k}" aria-pressed="${k === kind}">${k === 'all' ? '全部类型' : k} ${sourceItems.filter((i) => k === 'all' || i.kind === k).length}</button>`).join('')}</div>`;
  const placed = placeItems(paras, sourceItems.filter((i) => kind === 'all' || i.kind === kind));
  const bad = placed.filter((p) => p.item.problems.length).length;
  const sums = checksOf(record).map((c) => [c, shown[c] && readReport(shown[c]!, record)] as const)
    .map(([c, read]) => (read && read.ok && read.report.summary && (filter === 'all' || filter === c) ? `<p class="psum"><b>${esc(checkLabel(c))}</b> ${esc(read.report.summary)}</p>` : '')).join('');
  return tools + filters + kinds + attemptsHtml(record, shown) + errors.join('') + (errors.length && !placed.length ? '<p class="pcount">校验未完成。</p>' : countsHtml(placed)) + sums +
    (bad ? `<div class="perr" role="alert">有 ${bad} 条格式不对，已照样列出并注明问题。</div>` : '') + proofHtml(paras, placed);
}
