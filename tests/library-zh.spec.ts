// Browser tests for Chinese book cards on /library/: language filter, Douban stats, word counts, ranking, search, read matching, and discard/restore.
import { expect, test } from '@playwright/test';
import { stubFirebase, watchErrors } from './stub.ts';

const HOUSE = 'households/novel-stub-house';
const COVER_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="188" height="284"><rect width="188" height="284" fill="#c9d4d8"/></svg>';

const zhSampleBooks = [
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
  {
    slug: 'changhe-fengyun',
    title: '长河风云',
    author: '周远',
    gender: '♂',
    year: 2020,
    language: 'zh',
    words: 420000,
    category: '类型文学',
    novels: ['潮汐旧约'],
    recommend: 4,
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
];

test('Chinese cards support language filter, Douban stats, word lengths, ranking, search, similar, read and discard', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  const errors = watchErrors(page);
  const db = await stubFirebase(page);
  await page.route('https://example.com/covers/*', (route) => route.fulfill({ status: 200, contentType: 'image/svg+xml', body: COVER_SVG }));
  db.server(`${HOUSE}/library`, { books: JSON.stringify(zhSampleBooks), readRatings: '{}', updatedAt: '2027-01-01T00:00:00Z' });
  db.server(`${HOUSE}/libraryRead`, {});

  await page.goto('./library/');

  // Default order uses Douban rating count on the same scale as Goodreads: 30,000 > 12,000 > 2,000 > 0.
  await expect(page.locator('.lib-card h2')).toHaveText(['金陵春', 'Harbor Ledger', '外滩旧事', '长河风云']);

  // Cover images carry referrerpolicy="no-referrer".
  const firstCover = page.locator('.lib-card img.cov').first();
  await expect(firstCover).toHaveAttribute('referrerpolicy', 'no-referrer');

  // Douban score with link vs without link; word count in place of pages; no Goodreads link does not error.
  const jinling = page.locator('.lib-card', { has: page.locator('h2', { hasText: '金陵春' }) });
  await expect(jinling.locator('.by .pages')).toHaveText('25.5 万字');
  await expect(jinling.locator('.aw li')).toContainText('豆瓣');
  await expect(jinling.locator('.aw a')).toHaveAttribute('href', 'https://book.douban.com/subject/1000001/');
  await expect(jinling.locator('.aw a')).toContainText('8.7 30,000 人评分');

  const waitan = page.locator('.lib-card', { has: page.locator('h2', { hasText: '外滩旧事' }) });
  await expect(waitan.locator('.by .pages')).toHaveText('18 万字');
  await expect(waitan.locator('.aw li')).toContainText('豆瓣');
  await expect(waitan.locator('.aw li')).toContainText('8.3 2,000 人评分');
  await expect(waitan.locator('.aw a')).toHaveCount(0);

  // Language filter: 中文 / 英文.
  await page.locator('#f input[data-k="语言"][value="中文"]').check();
  await expect(page.locator('.lib-card h2')).toHaveText(['金陵春', '外滩旧事', '长河风云']);
  await page.locator('#f input[data-k="语言"][value="中文"]').uncheck();
  await page.locator('#f input[data-k="语言"][value="英文"]').check();
  await expect(page.locator('.lib-card h2')).toHaveText(['Harbor Ledger']);
  await page.locator('#f input[data-k="语言"][value="英文"]').uncheck();

  // Length filter buckets for words: <20万 short (18万 + 280页), 20-35万 medium (25.5万), >=35万 long (42万).
  const lengths = page.locator('#f input[data-k="篇幅"]');
  await expect(lengths).toHaveCount(3);
  await lengths.nth(0).check();
  await expect(page.locator('.lib-card h2')).toHaveText(['Harbor Ledger', '外滩旧事']);
  await lengths.nth(0).uncheck();
  await lengths.nth(1).check();
  await expect(page.locator('.lib-card h2')).toHaveText(['金陵春']);
  await lengths.nth(1).uncheck();
  await lengths.nth(2).check();
  await expect(page.locator('.lib-card h2')).toHaveText(['长河风云']);
  await lengths.nth(2).uncheck();

  // Search by Chinese author and title.
  await page.fill('#lib-search', '吱吱');
  await expect(page.locator('.lib-card h2')).toHaveText(['金陵春']);
  await page.fill('#lib-search', '外滩');
  await expect(page.locator('.lib-card h2')).toHaveText(['外滩旧事']);
  await page.fill('#lib-search', '');

  // Open Chinese card, check similar books, mark as read, verify read page matches card without Goodreads link.
  await jinling.locator('.tog').click();
  await expect(page.locator('.panel')).toContainText('江南世家风波中');
  await expect(page.locator('.panel .sim b').first()).toHaveText('外滩旧事');
  await page.locator('.panel .done').click();
  expect(db.at(`${HOUSE}/libraryRead/jinling-chun`)).toMatchObject({ title: '金陵春', author: '吱吱', rec: 'jinling-chun' });
  expect(db.at(`${HOUSE}/libraryRead/jinling-chun/goodreads`)).toBeNull();

  // Also add an imported Chinese read record (no `rec`, with Chinese fullwidth subtitle) and verify it matches 外滩旧事.
  db.server(`${HOUSE}/libraryRead/douban-1002`, { title: '外滩旧事（修订版）', author: '林微', rating: 4, date: '2026-06-01' });
  await page.reload();
  await expect(page.locator('.lib-tabs a')).toHaveText(['推书2', '已读2']);
  await expect(page.locator('.lib-card h2')).toHaveText(['Harbor Ledger', '长河风云']);

  await page.locator('.lib-tabs a', { hasText: '已读' }).click();
  await page.locator('.rd', { hasText: '外滩旧事' }).locator('.op').click();
  await expect(page.locator('.panel.ed .old')).toContainText('民国上海商行继承与旧情拉扯');
  await page.locator('.panel.ed .fin').click();

  // Discard and restore a Chinese recommendation.
  await page.locator('.lib-tabs a', { hasText: '推书' }).click();
  const changhe = page.locator('.lib-card', { has: page.locator('h2', { hasText: '长河风云' }) });
  await changhe.locator('.tog').click();
  await page.locator('.panel .discard').click();
  await expect(page.locator('.lib-undo')).toContainText('已删掉《长河风云》，不再推荐');
  await page.locator('.gone summary').click();
  await page.locator('.gone .restore').click();
  await expect(page.locator('.lib-card', { has: page.locator('h2', { hasText: '长河风云' }) })).toHaveCount(1);

  expect(errors).toEqual([]);
});
