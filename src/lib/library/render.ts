// Pure HTML renderers and filter definitions for the /library/ recommendation cards.
import { esc } from '../archive/ui.ts';
import { safeHttps, shortTitle, type LibraryBook, type LibraryRatings } from './schema.ts';
import type { Similar } from './similar.ts';

// Each shelf's ink, tint and motif live in library.css under [data-cat].
export const CATEGORIES = ['Literary', '类型文学', 'Nonfiction'];

const REGION_PLACES: Record<string, string[]> = {
  东南亚: ['马来亚', '马来西亚', '槟城', '新加坡', '越南', '泰国', '缅甸', '老挝', '柬埔寨', '菲律宾', '印度尼西亚'],
  香港与中国: ['香港', '澳门', '中国', '中国内地', '上海', '广州'],
  英国: ['英国', '伦敦', '苏格兰', '康沃尔'],
  美国: [
    '美国', '纽约', '纽约港', '哈莱姆', '芝加哥', '波士顿', '坦帕', '佛罗里达', '休斯敦', '洛杉矶', '好莱坞',
    '拉斯维加斯', '加利福尼亚州', '罗得岛州', '弗吉尼亚州', '新泽西州', '缅因州',
  ],
  欧洲大陆: [
    '法国', '德国', '意大利', '西班牙', '葡萄牙', '瑞士', '奥地利', '匈牙利', '波兰', '捷克', '捷克斯洛伐克', '中欧',
    '荷兰', '比利时', '低地国家', '瑞典', '挪威', '丹麦', '芬兰', '希腊', '特洛伊', '摩纳哥', '地中海', '加利西亚',
    '俄罗斯', '俄国', '苏联', '乌克兰', '欧洲',
  ],
  架空世界: ['架空'],
};
const REGION_GROUP = new Map(
  Object.entries(REGION_PLACES).flatMap(([group, places]) => places.map((place): [string, string] => [place, group])),
);

export const regionsOf = (book: LibraryBook) => [...new Set((book.tags?.地区 ?? []).map((x) => REGION_GROUP.get(x) ?? '其他地区'))];

export interface FilterGroup<T> {
  key: string;
  get: (item: T) => string[];
  order: string[];
}

export const FILTERS: FilterGroup<LibraryBook>[] = [
  { key: '书架', get: (b) => [b.category], order: CATEGORIES },
  {
    key: '故事年代',
    get: (b) => b.era ?? [],
    order: ['1914 年以前', '1914–1939', '二战时期', '战后至 1960 年代', '1970 年代以后'],
  },
  {
    key: '故事地点',
    get: regionsOf,
    order: [...Object.keys(REGION_PLACES), '其他地区'],
  },
  {
    key: '题材',
    get: (b) => b.tags?.题材 ?? [],
    order: [
      '金融与银行', '航运与商行', '家业与继承', '婚姻与旧情', '社交与名誉',
      '旧案与身世', '职场与制度', '战争与离散', '犯罪与黑帮', '幻想', '回忆录',
    ],
  },
];

export const LENGTHS = ['短 · 300页 / 20万字内', '中 · 300–499页 / 20–35万', '长 · 500页 / 35万字+'];

/** Index into LENGTHS for a page count. */
export const lengthOf = (pages: number) => (pages < 300 ? 0 : pages < 500 ? 1 : 2);

/** Index into LENGTHS for a Chinese word count. */
export const wordLengthOf = (words: number) => (words < 200_000 ? 0 : words < 350_000 ? 1 : 2);

export const formatWords = (words: number) =>
  (words >= 10_000 ? `${Number((words / 10_000).toFixed(1))} 万字` : `${words.toLocaleString('en-US')} 字`);

export const formatCollections = (count: number) =>
  (count >= 10_000 ? `${Number((count / 10_000).toFixed(1))} 万收藏` : `${count.toLocaleString('en-US')} 收藏`);

const formatPeople = (count: number) =>
  (count >= 10_000 ? `${Number((count / 10_000).toFixed(1))} 万人` : `${count.toLocaleString('en-US')} 人`);

const STAR_PATH = 'M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.4l-5.8 3.1 1.1-6.5L2.6 9.4l6.5-.9z';

const starRow = (fill: string) =>
  `<svg viewBox="0 0 120 24" fill="${fill}" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true">` +
  `${[0, 1, 2, 3, 4].map((i) => `<path transform="translate(${i * 24})" d="${STAR_PATH}"/>`).join('')}</svg>`;

/** Width of the filled layer in percent; a star's shape covers 2.6 to 21.4 of its 24 units. */
export const starWidth = (score: number | null | undefined) =>
  (score ? (Math.ceil(score) - 1) * 20 + (2.6 + 18.8 * (score % 1 || 1)) / 1.2 : 0);

export const starFill = (score: number | null | undefined) =>
  `${starRow('none')}<i style="width:${starWidth(score)}%">${starRow('currentColor')}</i>`;

/** Text without Chinese characters is set in the English face. */
export const langOf = (text: string) => (/[\u4e00-\u9fff]/.test(text) ? '' : ' lang="en"');

const COVER_GROUNDS = 6; // .tcov[data-g] in library.css

/** A cover of text only, for a book without a cover image; the title picks its colour, so a book always looks the same. */
export function textCover(className: string, { title, author }: { title: string; author: string }): string {
  const name = shortTitle(title);
  const ground = [...name].reduce((sum, char) => sum + char.codePointAt(0)!, 0) % COVER_GROUNDS;
  return `<div class="${className} tcov" data-g="${ground}" aria-hidden="true"${langOf(name)}><strong>${esc(name)}</strong><em>${esc(author)}</em></div>`;
}

export const paragraphs = (items: string[]) => items.map((x) => `<p${langOf(x)}>${esc(x)}</p>`).join('');

const clampPct = (value: number) => Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));

export function hasPanel(book: LibraryBook): boolean {
  return Boolean(book.blurb?.length || book.ratings || book.more?.length || book.chats?.length);
}

function renderStars(score: number | null): string {
  const valid = typeof score === 'number' && Number.isFinite(score) ? Math.max(0, Math.min(5, score)) : 0;
  const label = valid ? `${valid} 星` : '未填';
  return `<span class="stars" role="img" aria-label="推荐度 ${esc(label)}">${starFill(valid)}</span>`;
}

function renderRatings(ratings: LibraryRatings | null | undefined, title: string): string {
  if (!ratings || !Array.isArray(ratings.items) || !ratings.items.length) return '';
  const scale = Number.isFinite(ratings.scale) && ratings.scale > 0 ? ratings.scale : 10;
  const key = ratings.compare
    ? `<div class="key"><span><i></i>${esc(title)}</span><span><u></u>${esc(ratings.compare)}（读过）</span></div>`
    : '';
  const rows = ratings.items.map(([label, value, ref]) => {
    const valPct = clampPct((Number(value) / scale) * 100);
    const refMark = ref == null ? '' : `<u style="left:${clampPct((Number(ref) / scale) * 100)}%"></u>`;
    return `<dt>${esc(label)}</dt><dd class="track"><i style="width:${valPct}%"></i>${refMark}</dd><dd>${esc(value)}</dd><dd class="ref">${ref == null ? '' : esc(ref)}</dd>`;
  }).join('');
  return `<section class="rate"><h3>GPT 分项评分<small>满分 ${esc(scale)}${ratings.estimated ? '，GPT 估计' : ''}</small></h3>${key}<dl>${rows}</dl></section>`;
}

/** The card's first line: its shelf and how strongly it is recommended. */
export const shelfLine = (book: LibraryBook) => `${esc(book.category)}${renderStars(book.recommend)}`;

export function renderCard(book: LibraryBook, index: number, stats?: [number, number], pages?: number | null): string {
  const coverUrl = safeHttps(book.cover);
  const coverHtml = coverUrl
    ? `<img class="cov" src="${esc(coverUrl)}" alt="${esc(book.title)} 封面" referrerpolicy="no-referrer">`
    : textCover('cov', book);
  const douban = book.douban;
  const doubanUrl = safeHttps(book.links?.豆瓣);
  const jjwxc = book.jjwxc;
  const jjwxcUrl = safeHttps(book.links?.晋江);
  const grUrl = safeHttps(book.links?.Goodreads);
  const scoreItem = douban
    ? `<li class="aw-score"><span>豆瓣</span>${doubanUrl
      ? `<a href="${esc(doubanUrl)}" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:none">` +
        `<strong>${douban[0].toFixed(1)}</strong> ${douban[1].toLocaleString('en-US')} 人评分 <small>（快照）↗</small></a>`
      : `<div><strong>${douban[0].toFixed(1)}</strong> ${douban[1].toLocaleString('en-US')} 人评分 <small>（快照）</small></div>`}</li>`
    : jjwxc
      ? `<li class="aw-score"><span>晋江</span>${jjwxcUrl
        ? `<a href="${esc(jjwxcUrl)}" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:none">` +
          `<strong>${jjwxc[0].toFixed(1)}</strong> ${esc(formatCollections(jjwxc[1]))} <small>（快照）↗</small></a>`
        : `<div><strong>${jjwxc[0].toFixed(1)}</strong> ${esc(formatCollections(jjwxc[1]))} <small>（快照）</small></div>`}</li>`
      : stats && grUrl
        ? `<li class="aw-score"><span>Goodreads</span><a href="${esc(grUrl)}" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:none">` +
          `<strong>${stats[0].toFixed(2)}</strong> ${stats[1].toLocaleString('en-US')} 人评分 <small>（快照）↗</small></a></li>`
        : '';
  const headScore = douban
    ? [douban[0].toFixed(1), `豆瓣 ${formatPeople(douban[1])}`]
    : jjwxc
      ? [jjwxc[0].toFixed(1), `晋江 ${formatCollections(jjwxc[1])}`]
      : stats && grUrl
        ? [stats[0].toFixed(2), `Goodreads ${formatPeople(stats[1])}`]
        : null;
  const scoreHtml = headScore
    ? `<div class="score"><strong>${headScore[0]}</strong><small>${esc(headScore[1])}</small></div>`
    : '';
  const awards = (book.awards ?? []).map(([kind, text]) =>
    `<li><span class="${kind === '获奖' ? 'win' : ''}">${esc(kind)}</span>${esc(text)}</li>`).join('');
  const awardsHtml = scoreItem || awards ? `<ul class="aw">${scoreItem}${awards}</ul>` : '';
  const tagsHtml = Object.values(book.tags ?? {}).flat().map((t) => `<span>${esc(t)}</span>`).join('');
  const linksHtml = Object.entries(book.links ?? {})
    .map(([label, raw]) => [label, safeHttps(raw)] as const)
    .filter((entry): entry is [string, string] => Boolean(entry[1]))
    .map(([label, href]) => `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`)
    .join('');
  const genderHtml = book.gender ? `<b aria-label="${book.gender === '♀' ? '女作者' : '男作者'}">${esc(book.gender)}</b>` : '<b></b>';
  const lengthHtml = book.words
    ? `<span class="pages">${esc(formatWords(book.words))}</span>`
    : pages ? `<span class="pages">${pages} 页</span>` : '';
  return `<article class="lib-card" data-i="${index}" data-cat="${esc(book.category)}">` +
    `${coverHtml}` +
    `<div class="head"><div class="cat">${shelfLine(book)}</div>` +
    `<h2${langOf(book.title)}>${esc(book.title)}</h2>` +
    `<div class="meta"><div class="by">${esc(book.author)}${genderHtml}${esc(book.year)}${lengthHtml}</div>${scoreHtml}</div></div>` +
    `<div class="body">${awardsHtml}<div class="why">${paragraphs(book.reason ?? [])}</div>` +
    '<button type="button" class="tog" aria-expanded="false">展开</button></div>' +
    `<div class="lib-side"><div class="tags">${tagsHtml}</div><div class="links">${linksHtml}</div></div></article>`;
}

export function renderPanelInner(book: LibraryBook, ratings = book.ratings): string {
  const blurbHtml = book.blurb?.length ? `<h3>简介</h3><div class="full">${paragraphs(book.blurb)}</div>` : '';
  const moreHtml = (book.more ?? []).map(([heading, body]) => `<h3>${esc(heading)}</h3>${paragraphs(body)}`).join('');
  const chatsHtml = book.chats?.length
    ? `<h3>原聊天</h3><p>${book.chats.map(([title, id]) => `<a href="https://chatgpt.com/c/${encodeURIComponent(id)}" target="_blank" rel="noopener noreferrer">${esc(title)}</a>`).join('、')}</p>`
    : '';
  return `<div class="cols">${blurbHtml}${renderRatings(ratings, book.title)}${moreHtml}${chatsHtml}</div>`;
}

/** Only in the opened block, so scrolling past a card cannot mark it by accident. */
export const renderDone = (finished: boolean) =>
  `<button type="button" class="done" aria-pressed="${finished}">` +
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M2 8.5l4 4 8-9"/></svg>' +
  `${finished ? '已读完' : '读完了'}</button>`;

/** Deletes the recommendation; like 读完了 it stays off the card. */
export const renderDiscard = () => '<button type="button" class="discard">不看了，删掉</button>';

/** The deleted recommendations, folded up under the list. */
export const renderDiscarded = (entries: [id: string, title: string, author: string][]) => (entries.length
  ? `<details class="gone"><summary>删掉的书<small>${entries.length} 本</small></summary><ul>${entries.map(([id, title, author]) =>
    `<li><span><b${langOf(title)}>${esc(title)}</b>${esc(author)}</span><button type="button" class="txt restore" data-id="${esc(id)}">放回推书</button></li>`).join('')}</ul></details>`
  : '');

/** `indexOf` gives the book index that the page uses as a card's key. */
export function renderSimilar(similar: Similar[], indexOf: (book: LibraryBook) => number): string {
  if (!similar.length) return '';
  const items = similar.map(({ book, why }) => {
    const cover = safeHttps(book.cover);
    return `<li><button type="button" class="sim" data-i="${indexOf(book)}">` +
      `${cover ? `<img src="${esc(cover)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : textCover('scov', book)}` +
      `<span><b${langOf(book.title)}>${esc(book.title)}</b><span>${esc(book.author)}</span><small>${esc(why)}</small></span></button></li>`;
  }).join('');
  return `<section class="sims"><h3>相似的书</h3><ul>${items}</ul></section>`;
}

export function renderFilters<T>(items: T[], groups: FilterGroup<T>[]): string {
  return groups.map(({ key, get, order }) => {
    const options = order
      .map((value) => [value, items.filter((item) => get(item).includes(value)).length] as const)
      .filter(([, count]) => count > 0)
      .map(([value, count]) => {
        const swatch = CATEGORIES.includes(value) ? `<span class="sw" data-cat="${esc(value)}"></span>` : '';
        return `<label><input type="checkbox" data-k="${esc(key)}" value="${esc(value)}">${swatch}${esc(value)}<span class="n">${count}</span></label>`;
      })
      .join('');
    return `<fieldset><legend>${esc(key)}</legend>${options}</fieldset>`;
  }).join('');
}
