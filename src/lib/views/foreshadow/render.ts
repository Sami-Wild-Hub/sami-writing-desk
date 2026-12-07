// Render the foreshadow table as a live grid (cards on phones): every visible author cell is an input.
// The quote text links to its 埋设章节 location and 实际回收章节 links each chapter in place; no separate link lines.
import { esc } from '../../archive/ui.ts';
import type { NovelViewHost } from '../types.ts';
import type { ForeshadowData, ForeshadowRow } from './schema.ts';
import { STATUSES, plantingChapterText, plantingParts, rowKey, visibleColumns } from './model.js';

// Card role and short card label per known column; other columns render as labelled long text.
const ROLE: Record<string, string> = { 伏笔ID: 'id', '伏笔／线索内容': 'content', 埋设章节: 'meta', 重要程度: 'meta', 是否已收: 'state', 实际回收章节: 'meta' };
const SHORT: Record<string, string> = { 埋设章节: '埋设', 重要程度: '重要', 是否已收: '', 实际回收章节: '回收' };
// Cells whose display text is a link; the input appears in place of the text while the cell has focus.
const LINKED = new Set(['伏笔／线索内容', '实际回收章节']);
export const columnClass = (header: string) => `fsh-${ROLE[header] ?? 'long'}`;
export const STATUS_LABEL: Record<string, string> = { '': '未收' };

/** The paragraph (0 = unknown) a quote was copied from in a chapter, found in the chapter's text. */
export type Locate = (chapter: number, quote: string) => number;

function readerLink(host: NovelViewHost, path: string, hash: string, label: string, kind: string, extra = '', title = '') {
  const href = host.readerHref(path, hash);
  return href ? `<a class="fsh-link${extra}" tabindex="-1" data-kind="${kind}" data-doc-path="${esc(path)}" data-doc-hash="${hash}"${title ? ` title="${esc(title)}"` : ''} href="${esc(href)}">${esc(label)}</a>`
    : `${esc(label)}<span class="fsh-unavailable">（尚未同步）</span>`;
}

export function plantingHtml(text: string, host: NovelViewHost) {
  return plantingParts(text).map(p => p.chapter
    ? readerLink(host, `source/C${p.chapter}.md`, p.paragraph ? `#p${p.paragraph}` : '', p.text, 'planting') : esc(p.text)).join('');
}

// The quote links to the paragraph it was copied from: the first planting location in 埋设章节 that names a
// paragraph, or else the paragraph where the quote is found in a planted chapter's text; else the first chapter.
export function quoteHtml(row: ForeshadowRow, host: NovelViewHost, locate?: Locate) {
  const text = row.author['伏笔／线索内容'], parts = plantingParts(row.author['埋设章节'] ?? '').filter(p => p.chapter);
  if (!text || !parts.length) return esc(text);
  let at = parts[0], found = 0;
  for (const part of parts) {
    const n = part.paragraph || locate?.(part.chapter!, text) || 0;
    if (n) { at = part; found = part.paragraph ? 0 : n; break; }
  }
  const paragraph = at.paragraph || found;
  return readerLink(host, `source/C${at.chapter}.md`, paragraph ? `#p${paragraph}` : '', text, 'planting', ' fsh-quote',
    found ? `按引文自动定位：第${at.chapter}章第${found}段` : '');
}

// Each Cn written in 实际回收章节 links to that chapter; the rest of the author's text stays as written.
export function recoveryHtml(text: string, host: NovelViewHost) {
  return text.split(/(C[1-9]\d*)/).map((part, i) => i % 2
    ? readerLink(host, `source/${part}.md`, '', part, 'recovery') : esc(part)).join('');
}

export function viewHtml(header: string, row: ForeshadowRow, host: NovelViewHost, locate?: Locate) {
  return header === '伏笔／线索内容' ? quoteHtml(row, host, locate) : recoveryHtml(row.author[header], host);
}

export function statusOptions(value: string) {
  return [...new Set(['', ...STATUSES, value])].map(v =>
    `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(STATUS_LABEL[v] ?? v)}</option>`).join('');
}

// What a cell's input shows for the stored text: 埋设章节 shows chapter numbers only.
export const cellValue = (header: string, text: string) => header === '埋设章节' ? plantingChapterText(text) : text;

// A textarea's content loses one leading newline when parsed, so one is added to keep the author's text exact.
const textarea = (header: string, text: string) =>
  `<textarea class="fsh-input" rows="1" data-col="${esc(header)}" aria-label="${esc(header)}" spellcheck="false">\n${esc(text)}</textarea>`;

export function cellHtml(header: string, row: ForeshadowRow, host: NovelViewHost, locate?: Locate) {
  const text = row.author[header];
  if (header === '是否已收') return `<select class="fsh-input" data-col="是否已收" aria-label="是否已收">${statusOptions(text)}</select>`;
  if (LINKED.has(header)) return `<div class="fsh-view" aria-hidden="true">${viewHtml(header, row, host, locate)}</div>${textarea(header, text)}`;
  return textarea(header, cellValue(header, text));
}

export function cellClass(header: string, row: ForeshadowRow) {
  return `${columnClass(header)}${LINKED.has(header) ? ' fsh-linked' : ''}${row.author[header] ? '' : ' fsh-empty'}`;
}

export function rowHtml(data: ForeshadowData, row: ForeshadowRow, host: NovelViewHost, locate?: Locate) {
  const cells = visibleColumns(data).map(({ header }) =>
    `<td class="${cellClass(header, row)}" data-label="${esc(SHORT[header] ?? header)}">${cellHtml(header, row, host, locate)}</td>`).join('');
  return `<tr data-key="${esc(rowKey(row))}" data-state="${esc(row.author['是否已收'] ?? '')}">${cells}</tr>`;
}
