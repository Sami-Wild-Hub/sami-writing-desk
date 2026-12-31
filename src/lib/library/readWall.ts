// The read wall: one tile per read record, with its filter groups and sort order.
import { esc } from '../archive/ui.ts';
import { langOf, starFill, type FilterGroup } from './render.ts';
import { safeHttps, type ReadRecord } from './schema.ts';

export type ReadEntry = [id: string, record: ReadRecord];
export type ReadSort = 'time' | 'score';

/** Title without its series or subtitle. */
export const shortTitle = (title: string) => title.split(/: | \[| \(/)[0];

export const scoreHtml = (rating: number | undefined) => (rating
  ? `<span class="stars" role="img" aria-label="我打了 ${rating} 星">${starFill(rating)}</span>${rating}`
  : '<span>没打分</span>');

const yearOf = (record: ReadRecord) => (record.date ? `${record.date.slice(0, 4)} 年` : '没填日期');

const dayOf = (date: string | undefined) => {
  if (!date) return '没填日期';
  const [year, month, day] = date.split('-');
  return `${year}年${Number(month)}月${Number(day)}日`;
};

const BANDS = ['5 星', '4 – 4.9 星', '3 – 3.9 星', '3 星以下', '没打分'];
const bandOf = ({ rating }: ReadRecord) =>
  BANDS[!rating ? 4 : rating >= 5 ? 0 : rating >= 4 ? 1 : rating >= 3 ? 2 : 3];

export const readFilters = (records: ReadRecord[]): FilterGroup<ReadRecord>[] => [
  { key: '评分', get: (record) => [bandOf(record)], order: BANDS },
  { key: '哪年读完', get: (record) => [yearOf(record)], order: [...new Set(records.map(yearOf))].sort().reverse() },
];

export const blankCover = (record: ReadRecord) =>
  `<div class="rcov nocov" lang="en">${esc(shortTitle(record.title))}<i>${esc(record.author)}</i></div>`;

function renderTile([id, record]: ReadEntry, heading: string): string {
  const cover = safeHttps(record.cover);
  const title = shortTitle(record.title);
  const review = record.review?.trim();
  return `<div class="cell${review ? ' wide' : ''}"><div class="rule">${heading}</div>` +
    `<article class="rd" data-id="${esc(id)}"><div class="sc">${scoreHtml(record.rating)}</div>` +
    `${cover ? `<img class="rcov" src="${esc(cover)}" alt="" loading="lazy">` : blankCover(record)}` +
    `<div class="tt"><h3 lang="en"><button type="button" class="op" aria-expanded="false">${esc(title)}</button></h3><p>${esc(record.author)}</p></div>` +
    `${review ? `<div class="say"><p${langOf(review)}>${esc(review)}</p></div>` : ''}` +
    `<div class="ft"><time>${dayOf(record.date)}</time>${record.rec ? '<span>推书来的</span>' : ''}</div></article></div>`;
}

/** The year (or score) is written only above the first tile it covers. */
export function renderWall(entries: ReadEntry[], sort: ReadSort): string {
  const groupOf = sort === 'time' ? yearOf : ({ rating }: ReadRecord) => (rating ? `${rating} 星` : '没打分');
  const byTime = ([, a]: ReadEntry, [, b]: ReadEntry) => (b.date ?? '').localeCompare(a.date ?? '');
  const sorted = [...entries].sort((a, b) => (sort === 'score' ? (b[1].rating ?? 0) - (a[1].rating ?? 0) : 0) || byTime(a, b));
  const groups = sorted.map(([, record]) => groupOf(record));
  return sorted.map((entry, i) => renderTile(entry, i && groups[i - 1] === groups[i]
    ? ''
    : `<h2>${esc(groups[i])}<small>${groups.filter((group) => group === groups[i]).length} 本</small></h2>`)).join('');
}
