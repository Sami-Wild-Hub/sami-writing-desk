// Browser tests for the split /library/ (English) and /library/zh/ (Chinese) pages, JJWXC stats, read records, sub-scores, and empty states.
import { expect, test } from '@playwright/test';
import { stubFirebase, watchErrors } from './stub.ts';

const HOUSE = 'households/novel-stub-house';
const COVER_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="188" height="284"><rect width="188" height="284" fill="#c9d4d8"/></svg>';

const mixedBooks = [
  {
    slug: 'harbor-ledger',
    title: 'Harbor Ledger',
    author: 'Clara Venn',
    gender: '♀',
    year: 1928,
    pages: 280,
    goodreads: [4.2, 12000],
    category: 'Literary',
    novels: ['潮汐旧约'],
    recommend: 4.5,
    cover: 'https://example.com/covers/harbor-ledger.jpg',
    awards: [],
    era: ['1914–1939'],
    tags: { 年代: ['1920s'], 地区: ['香港'], 题材: ['航运与商行', '婚姻与旧情'] },
    reason: ['英文商行旧情样本。'],
    blurb: ['A shipping clerk uncovers a secret ledger in 1920s Hong Kong.'],
    more: [['和你读过的书比（调研补充）', ['比读过的书更收着写。']]],
    links: { Goodreads: 'https://www.goodreads.com/book/show/1001', Amazon: 'https://example.com/harbor-ledger' },
    chats: [],
  },
  {
    slug: 'jinling-chun',
    title: '金陵春',
    author: '吱吱',
    gender: '♀',
    year: 2016,
    language: 'zh',
    words: 255000,
    douban: [8.7, 30000],
    jjwxc: [9.5, 900000],
    category: '类型文学',
    novels: ['潮汐旧约'],
    recommend: 4.5,
    cover: 'https://example.com/covers/jinling-chun.jpg',
    awards: [],
    era: ['1914 年以前'],
    tags: { 年代: ['明清'], 地区: ['中国'], 题材: ['家业与继承', '婚姻与旧情'] },
    reason: ['世家内宅与商号产业交织的长篇样本。'],
    blurb: ['江南世家风波中，女主一步步稳住家业与婚姻。'],
    ratings: { scale: 10, items: [['Prose', 8.5, 8], ['Plot architecture', 8.5, 8], ['Romantic tension', 8, 7.5]] },
    more: [['和你读过的书比（调研补充）', ['和《外滩旧事》一样擅长写体面人之间的暗涌。']]],
    links: { 豆瓣: 'https://book.douban.com/subject/1000001/', 晋江: 'https://www.jjwxc.net/onebook.php?novelid=1001' },
    chats: [['中文推书', 'chat-zh-1']],
  },
  {
    slug: 'changhe-fengyun',
    title: '长河风云',
    author: '周远',
    gender: '♂',
    year: 2020,
    language: 'zh',
    words: 420000,
    jjwxc: [9.6, 524643],
    category: '类型文学',
    novels: ['潮汐旧约'],
    recommend: 4.5,
    cover: 'https://example.com/covers/changhe-fengyun.jpg',
    awards: [],
    era: ['1914 年以前'],
    tags: { 年代: ['晚清'], 地区: ['中国'], 题材: ['家业与继承'] },
    reason: ['晚清漕运家族兴衰。'],
    blurb: ['运河沿岸商帮三代沉浮。'],
    more: [['和你读过的书比（调研补充）', ['格局更大。']]],
    links: { 晋江: 'https://www.jjwxc.net/onebook.php?novelid=1003' },
    chats: [],
  },
  {
    slug: 'waitan-jiushi',
    title: '外滩旧事',
    author: '林微',
    gender: '♀',
    year: 2022,
    language: 'zh',
    words: 180000,
    douban: [8.3, 2000],
    category: 'Literary',
    novels: ['潮汐旧约'],
    recommend: 4.5,
    cover: 'https://example.com/covers/waitan-jiushi.jpg',
    awards: [],
    era: ['1914–1939'],
    tags: { 年代: ['1930s'], 地区: ['上海'], 题材: ['航运与商行', '婚姻与旧情'] },
    reason: ['民国上海商行继承与旧情拉扯。'],
    blurb: ['外滩老字号商行风波与旧情纠葛。'],
    more: [['和你读过的书比（调研补充）', ['节奏比《金陵春》更紧。']]],
    links: { 微信读书: 'https://weread.qq.com/web/bookDetail/1002' },
    chats: [['中文推书', 'chat-zh-1']],
  },
];

const mixedRead = {
  'goodreads-1000001': { title: 'Lantern Season', author: 'Ida Marsh', rating: 4, date: '2024-11-02' },
  'zh-unmatched-1': { title: '知否？知否？应是绿肥红瘦', author: '关心则乱' },
  'douban-1002': { title: '外滩旧事（修订版）', author: '林微', rating: 4, date: '2026-06-01' },
};

test('English and Chinese pages isolate books, read records, discarded books, and switch cleanly', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  const errors = watchErrors(page);
  const db = await stubFirebase(page);
  await page.route('https://example.com/covers/*', (route) => route.fulfill({ status: 200, contentType: 'image/svg+xml', body: COVER_SVG }));
  db.server(`${HOUSE}/library`, { books: JSON.stringify(mixedBooks), readRatings: '{}', updatedAt: '2027-01-01T00:00:00Z' });
  db.server(`${HOUSE}/libraryRead`, structuredClone(mixedRead));

  // English page shows only English books and English read records, and has no 语言 filter.
  await page.goto('./library/');
  await expect(page.locator('.lib-lang a')).toHaveText(['英文', '中文']);
  await expect(page.locator('.lib-lang a[aria-current="page"]')).toHaveText('英文');
  await expect(page.locator('#f legend', { hasText: '语言' })).toHaveCount(0);
  await expect(page.locator('.lib-tabs a')).toHaveText(['推书1', '已读1']);
  await expect(page.locator('.lib-card h2')).toHaveText(['Harbor Ledger']);
  await page.locator('.lib-tabs a', { hasText: '已读' }).click();
  await expect(page.locator('.rd h3')).toHaveText(['Lantern Season']);

  // Switch to Chinese page via the top bar link.
  await page.locator('.lib-lang a', { hasText: '中文' }).click();
  await expect(page).toHaveURL(/\/library\/zh\/$/);
  await expect(page.locator('.lib-lang a[aria-current="page"]')).toHaveText('中文');
  await expect(page.locator('#f legend', { hasText: '语言' })).toHaveCount(0);
  await expect(page.locator('.lib-tabs a')).toHaveText(['推书2', '已读2']);

  // JJWXC-only card ranks by collections/10 (524,643 / 10 = 52,464 > 30,000 Douban), so 长河风云 ranks above 金陵春.
  await expect(page.locator('.lib-card h2')).toHaveText(['长河风云', '金陵春']);

  // JJWXC display: 晋江 9.6 and 52.5 万收藏, linked to links.晋江, without 人评分.
  const changhe = page.locator('.lib-card', { has: page.locator('h2', { hasText: '长河风云' }) });
  await expect(changhe.locator('.aw li')).toContainText('晋江');
  await expect(changhe.locator('.aw a')).toHaveAttribute('href', 'https://www.jjwxc.net/onebook.php?novelid=1003');
  await expect(changhe.locator('.aw a')).toContainText('9.6 52.5 万收藏');
  await expect(changhe.locator('.aw')).not.toContainText('人评分');

  // Book with both douban and jjwxc still shows Douban.
  const jinling = page.locator('.lib-card', { has: page.locator('h2', { hasText: '金陵春' }) });
  await expect(jinling.locator('.aw li')).toContainText('豆瓣');
  await expect(jinling.locator('.aw a')).toContainText('8.7 30,000 人评分');

  // Similar books on the Chinese page stay within Chinese books.
  await jinling.locator('.tog').click();
  await expect(page.locator('.panel .sim b')).toHaveText(['长河风云']);
  await page.locator('.panel .discard').click();
  await expect(page.locator('.gone')).toContainText('金陵春');

  // Discarded Chinese book does not leak onto the English page.
  await page.locator('.lib-lang a', { hasText: '英文' }).click();
  await expect(page.locator('.gone')).toHaveCount(0);
  await page.locator('.lib-lang a', { hasText: '中文' }).click();
  await page.locator('.gone summary').click();
  await page.locator('.gone .restore').click();
  await expect(page.locator('.lib-card', { has: page.locator('h2', { hasText: '金陵春' }) })).toHaveCount(1);

  expect(errors).toEqual([]);
});

test('Chinese read wall supports unmatched records without rating/date, editing stars, review, date, and sub-scores', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  const errors = watchErrors(page);
  const db = await stubFirebase(page);
  await page.route('https://example.com/covers/*', (route) => route.fulfill({ status: 200, contentType: 'image/svg+xml', body: COVER_SVG }));
  db.server(`${HOUSE}/library`, { books: JSON.stringify(mixedBooks), readRatings: '{}', updatedAt: '2027-01-01T00:00:00Z' });
  db.server(`${HOUSE}/libraryRead`, structuredClone(mixedRead));

  await page.goto('./library/zh/#read');
  await expect(page.locator('.rd h3')).toHaveText(['外滩旧事', '知否？知否？应是绿肥红瘦']);

  // Unmatched Chinese record with no rating or date renders cleanly and can be rated, reviewed, dated, and sub-scored.
  const zhifou = page.locator('.rd', { hasText: '知否' });
  await expect(zhifou.locator('.sc')).toHaveText('没打分');
  await expect(zhifou.locator('time')).toHaveText('没填日期');
  await zhifou.locator('.op').click();

  const editor = page.locator('.panel.ed');
  await editor.getByLabel('4.5 星').click();
  await editor.locator('input[type="date"]').fill('2026-08-15');
  await editor.locator('textarea').fill('宅斗细节很耐看。');

  const chart = editor.locator('.scores');
  await chart.locator('.change').click();
  await chart.locator('.row[data-name="Prose"] input').fill('8.5');
  await chart.locator('.row[data-name="Plot architecture"] input').fill('9');
  await expect.poll(() => db.at(`${HOUSE}/libraryRead/zh-unmatched-1`)).toMatchObject({
    title: '知否？知否？应是绿肥红瘦',
    author: '关心则乱',
    rating: 4.5,
    date: '2026-08-15',
    review: '宅斗细节很耐看。',
  });
  await expect.poll(() => db.at(`${HOUSE}/libraryRead/scores--zh-unmatched-1`)).toEqual({
    title: '知否？知否？应是绿肥红瘦',
    author: '关心则乱',
    review: 'Prose 8.5\nPlot architecture 9',
  });

  // Reload and verify stars, date, review, and sub-scores persist on the Chinese page.
  await page.reload();
  await expect(zhifou.locator('.sc')).toHaveText('4.5');
  await expect(zhifou.locator('time')).toHaveText('2026年8月15日');
  await expect(zhifou.locator('.say')).toHaveText('宅斗细节很耐看。');
  await zhifou.locator('.op').click();
  await expect(page.locator('.panel.ed .scores .row[data-name="Prose"] b')).toHaveText('8.5');
  await expect(page.locator('.panel.ed .scores .row[data-name="Plot architecture"] b')).toHaveText('9');

  // English page remains unaffected by the Chinese read record and its scores-- entry.
  await page.goto('./library/#read');
  await expect(page.locator('.rd h3')).toHaveText(['Lantern Season']);
  expect(errors).toEqual([]);
});

test('empty Chinese page shows empty states without errors', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  const errors = watchErrors(page);
  await stubFirebase(page);

  // Default stub database has only English books and English read records.
  await page.goto('./library/zh/');
  await expect(page.locator('.lib-tabs a')).toHaveText(['推书0', '已读0']);
  await expect(page.locator('.lib-empty')).toHaveText('还没有推书');

  await page.locator('.lib-tabs a', { hasText: '已读' }).click();
  await expect(page.locator('.lib-empty')).toHaveText('还没有已读记录');
  expect(errors).toEqual([]);
});

test('Chinese cards on a 390px phone show Douban and JJWXC scores in head and expand on card tap', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const errors = watchErrors(page);
  const db = await stubFirebase(page);
  await page.route('https://example.com/covers/*', (route) => route.fulfill({ status: 200, contentType: 'image/svg+xml', body: COVER_SVG }));
  db.server(`${HOUSE}/library`, { books: JSON.stringify(mixedBooks), readRatings: '{}', updatedAt: '2027-01-01T00:00:00Z' });
  db.server(`${HOUSE}/libraryRead`, structuredClone(mixedRead));

  await page.goto('./library/zh/');
  const changhe = page.locator('.lib-card', { has: page.locator('h2', { hasText: '长河风云' }) });
  const jinling = page.locator('.lib-card', { has: page.locator('h2', { hasText: '金陵春' }) });

  await expect(changhe.locator('.score strong')).toHaveText('9.6');
  await expect(changhe.locator('.score small')).toHaveText('晋江 52.5 万收藏');
  await expect(jinling.locator('.score strong')).toHaveText('8.7');
  await expect(jinling.locator('.score small')).toHaveText('豆瓣 3 万人');
  await expect(changhe.locator('.tags')).toBeHidden();
  await expect(changhe.locator('.links')).toBeHidden();

  await changhe.locator('.why p').first().click();
  await expect(changhe.locator('.tog')).toHaveText('收起');
  await expect(changhe.locator('.tags')).toBeVisible();
  await expect(changhe.locator('.links')).toBeVisible();
  await expect(changhe.locator('.aw')).toBeHidden();
  await expect(changhe.locator('.tags')).toBeInViewport();
  expect(errors).toEqual([]);
});
