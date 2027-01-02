// Text covers of /library/: a recommendation whose cover image fails to load, and a Chinese one without an image.
import { expect, test } from '@playwright/test';
import { stubFirebase, watchErrors } from './stub.ts';

const HOUSE = 'households/novel-stub-house';
const book = (slug: string, title: string, author: string, cover: string) => ({
  slug, title, author, gender: '', year: 2020, language: 'zh', words: 200000, category: '类型文学', novels: ['潮汐旧约'], recommend: 4, cover,
  awards: [], era: [], tags: { 年代: [], 地区: ['中国'], 题材: ['家业与继承'] }, reason: ['样本。'], blurb: ['样本。'],
  more: [['和你读过的书比（调研补充）', ['样本。']]], links: {}, chats: [],
});

test('a book without a usable cover image gets its title and author as the cover', async ({ page }, info) => {
  const errors = watchErrors(page);
  const db = await stubFirebase(page);
  const books = [book('chang-he', '长河风云', '江行舟', ''), book('wai-tan', '外滩旧事里的最后一位账房先生', '沈望潮', 'https://example.com/covers/gone.jpg')];
  db.server(`${HOUSE}/library`, { books: JSON.stringify(books), readRatings: '{}', updatedAt: '2027-01-01T00:00:00Z' });
  db.server(`${HOUSE}/libraryRead`, { 'yi-bu': { title: '一步登高', author: '陆行', rating: 5, date: '2024-06-01' } });
  await page.route('https://example.com/covers/*', (route) => route.fulfill({ status: 404 }));
  await page.goto('./library/zh/');
  await expect(page.locator('.lib-card .cov.tcov strong')).toHaveCount(2);
  await expect(page.locator('.lib-card', { hasText: '长河风云' }).locator('.tcov strong')).toHaveText('长河风云');
  await expect(page.locator('.lib-card', { hasText: '外滩旧事' }).locator('.tcov em')).toHaveText('沈望潮');
  await page.locator('.lib-card', { hasText: '长河风云' }).locator('.tog').click();
  await expect(page.locator('.sim .scov.tcov strong')).toHaveText('外滩旧事里的最后一位账房先生');
  await page.screenshot({ path: info.outputPath('cards.png') });
  await page.goto('./library/zh/#read');
  await expect(page.locator('.rd .rcov.tcov strong')).toHaveText('一步登高');
  await page.screenshot({ path: info.outputPath('read.png') });
  expect(errors.filter((error) => !error.startsWith('Failed to load resource'))).toEqual([]);
});
