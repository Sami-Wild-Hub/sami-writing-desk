// Browser tests for the read records on /library/: the read wall, marking, rating, reviewing, putting back, and save failures.
import { expect, test, type Page } from '@playwright/test';
import { stubFirebase, watchErrors } from './stub.ts';

const READ = 'households/novel-stub-house/libraryRead';
const tile = (page: Page, title: string) => page.locator('.rd', { hasText: title });
const card = (page: Page, title: string) => page.locator('.lib-card', { hasText: title });
/** 读完了 sits in the opened block, not on the card. */
const finish = async (page: Page, title: string) => {
  await expect(card(page, title).locator('.done')).toHaveCount(0);
  await card(page, title).locator('.tog').click();
  await page.locator('.panel .done').click();
};
const localDay = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.route('https://example.com/covers/*', (route) => route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="188" height="284"/>' }));
});

test('the read wall groups by year or score, searches and filters', async ({ page }) => {
  const errors = watchErrors(page);
  await stubFirebase(page);
  await page.goto('./library/#read');
  await expect(page.locator('.rd h3')).toHaveText(['Already Finished Book', 'Lantern Season', 'Quiet Freight']);
  await expect(page.locator('.rule h2')).toHaveText(['2025 年1 本', '2024 年2 本']);
  await expect(page.locator('#novel')).toBeHidden();
  // Imported quarter scores show as they are; a review is text, never markup; only https covers load.
  await expect(tile(page, 'Already Finished Book').locator('.sc')).toHaveText('4.25');
  await expect(tile(page, 'Already Finished Book').locator('.say')).toHaveText('最后一章 <b>最好</b>。');
  await expect(tile(page, 'Quiet Freight').locator('.sc')).toHaveText('没打分');
  await expect(page.locator('.rd img')).toHaveCount(0);
  await expect(tile(page, 'Quiet Freight').locator('.tcov strong')).toHaveText('Quiet Freight');
  await expect(tile(page, 'Quiet Freight').locator('.tcov em')).toHaveText('Owen Pell');

  await page.selectOption('#lib-sort', 'score');
  await expect(page.locator('.rule h2')).toHaveText(['4.25 星1 本', '3 星1 本', '没打分1 本']);
  await page.fill('#lib-search', 'marsh');
  await expect(page.locator('.rd h3')).toHaveText(['Lantern Season']);
  await page.fill('#lib-search', '');
  await page.locator('#f input[data-k="哪年读完"][value="2024 年"]').check();
  await expect(page.locator('.rd')).toHaveCount(2);
  await page.locator('#f input[data-k="评分"][value="没打分"]').check();
  await expect(page.locator('.rd h3')).toHaveText(['Quiet Freight']);
  expect(errors).toEqual([]);
});

test('marking a recommendation as read, rating and reviewing it survive a reload', async ({ page }) => {
  const errors = watchErrors(page);
  const db = await stubFirebase(page);
  await page.goto('./library/');
  await finish(page, 'Harbor Ledger');
  await expect(card(page, 'Harbor Ledger')).toHaveClass(/finished/);
  await expect(card(page, 'Harbor Ledger').locator('.cat')).toHaveText('已读完没打分');
  await expect(page.locator('.lib-tabs a')).toHaveText(['推书1', '已读4']);
  const editor = page.locator('.panel.ed');
  await expect(editor.locator('.save')).toHaveText('已保存');
  expect(db.at(`${READ}/harbor-ledger`)).toEqual({
    title: 'Harbor Ledger', author: 'Clara Venn', date: localDay(), cover: 'https://example.com/covers/harbor-ledger.jpg', rec: 'harbor-ledger',
  });

  await editor.getByLabel('4.5 星').click();
  await expect(card(page, 'Harbor Ledger').locator('.cat')).toHaveText('已读完4.5');
  await editor.locator('textarea').fill('账本那条线很好。\n<i>结尾</i>收得快。');
  await expect(editor.locator('.save')).toHaveText('已保存');
  await expect.poll(() => db.at(`${READ}/harbor-ledger`)).toMatchObject({ rating: 4.5, review: '账本那条线很好。\n<i>结尾</i>收得快。' });

  await page.reload();
  await expect(page.locator('.lib-bar h1')).toBeVisible();
  await expect(card(page, 'Harbor Ledger')).toHaveCount(0);
  await page.locator('.lib-tabs a', { hasText: '已读' }).click();
  await expect(tile(page, 'Harbor Ledger').locator('.sc')).toHaveText('4.5');
  await expect(tile(page, 'Harbor Ledger').locator('.say')).toHaveText('账本那条线很好。\n<i>结尾</i>收得快。');
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('library-read-pending')))).toEqual([]);
  expect(errors).toEqual([]);
});

test('an existing review can be changed, a score and date cleared, beside the original recommendation', async ({ page }) => {
  const db = await stubFirebase(page);
  await page.goto('./library/#read');
  await tile(page, 'Already Finished Book').locator('.op').click();
  const editor = page.locator('.panel.ed');
  await expect(editor.locator('.old')).toContainText('推荐度 5 星');
  await expect(editor.locator('.all')).toContainText('已读样本。');
  await expect(editor.locator('input:checked')).toHaveCount(0);
  await editor.locator('textarea').fill('改过的评价');
  // Closing right after typing must not lose the last words.
  await page.keyboard.press('Escape');
  await expect(editor).toHaveCount(0);
  await expect(tile(page, 'Already Finished Book').locator('.say')).toHaveText('改过的评价');
  await expect.poll(() => db.at(`${READ}/already-finished-book/review`)).toBe('改过的评价');
  expect(db.at(`${READ}/already-finished-book/rating`)).toBe(4.25);

  await tile(page, 'Already Finished Book').locator('.op').click();
  await editor.locator('.clr').click();
  await editor.locator('input[type=date]').fill('');
  await editor.locator('textarea').fill('');
  await editor.locator('.fin').click();
  await expect.poll(() => db.at(`${READ}/already-finished-book`)).toEqual({ title: 'Already Finished Book', author: 'Nora Reed', rec: 'already-finished-book' });
  await expect(tile(page, 'Already Finished Book').locator('time')).toHaveText('没填日期');
});

test('an imported record finds its card by title and author, and leaves the recommendations', async ({ page }) => {
  const db = await stubFirebase(page);
  await page.goto('./library/');
  await expect(card(page, 'Harbor Ledger')).toHaveCount(1);
  db.server(`${READ}/goodreads-1000003`, { title: 'Harbor Ledger: A Novel (Tidewater, #1)', author: 'Clara J. Venn', goodreads: '1000003', rating: 4 });
  await page.reload();
  await expect(page.locator('.lib-tabs a')).toHaveText(['推书1', '已读4']);
  await expect(card(page, 'Harbor Ledger')).toHaveCount(0);
  await page.locator('.lib-tabs a', { hasText: '已读' }).click();
  await tile(page, 'Harbor Ledger').locator('.op').click();
  const editor = page.locator('.panel.ed');
  await expect(editor.locator('.old h4')).toHaveText('适配度4.5 星');
  await expect(editor.locator('.old .why')).toContainText('写商行账本与旧情交织的样本书。');
  await expect(editor.locator('.all')).toContainText('A shipping clerk uncovers a secret ledger');
  // Only a record that came from a recommendation can go back to it; any other is deleted.
  await expect(editor.locator('.back')).toHaveText('没读过，从已读删掉');
});

test('a wrong cover is replaced by pasting another https link', async ({ page }) => {
  const db = await stubFirebase(page);
  await page.goto('./library/#read');
  await tile(page, 'Lantern Season').locator('.op').click();
  const link = page.locator('.ed').getByLabel('封面链接');
  await link.fill('http://example.com/covers/plain.jpg');
  await expect(page.locator('.ed .save')).toHaveText('封面链接要以 https:// 开头');
  await link.fill('https://example.com/covers/lantern.jpg');
  await expect(page.locator('.ed .save')).toHaveText('已保存');
  expect(db.at(`${READ}/goodreads-1000001`)).toMatchObject({ cover: 'https://example.com/covers/lantern.jpg', rating: 3, date: '2024-11-02' });
  await page.locator('.ed .fin').click();
  await expect(tile(page, 'Lantern Season').locator('img')).toHaveAttribute('src', 'https://example.com/covers/lantern.jpg');
});

test('a book put back returns to the recommendations; written words need a confirmation', async ({ page }) => {
  const db = await stubFirebase(page);
  await page.goto('./library/');
  await finish(page, 'Harbor Ledger');
  await page.locator('.back').click();
  await expect(card(page, 'Harbor Ledger')).not.toHaveClass(/finished/);
  await card(page, 'Harbor Ledger').locator('.tog').click();
  await expect(page.locator('.panel .done')).toHaveText('读完了');
  await expect.poll(() => db.at(`${READ}/harbor-ledger`)).toBeNull();
  await expect(page.locator('.lib-tabs a')).toHaveText(['推书2', '已读3']);

  await page.goto('./library/#read');
  await tile(page, 'Already Finished Book').locator('.op').click();
  page.once('dialog', (dialog) => dialog.dismiss());
  await page.locator('.back').click();
  await expect(page.locator('.panel.ed')).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await page.locator('.back').click();
  await expect(tile(page, 'Already Finished Book')).toHaveCount(0);
  await page.locator('.lib-tabs a', { hasText: '推书' }).click();
  await expect(card(page, 'Already Finished Book')).toBeVisible();
  await page.reload();
  await expect(card(page, 'Already Finished Book')).toBeVisible();
});

test('offline edits are reported as unsaved and reach the database once the line is back', async ({ page, context }) => {
  const db = await stubFirebase(page);
  await page.goto('./library/#read');
  await tile(page, 'Quiet Freight').locator('.op').click();
  await context.setOffline(true);
  db.goOffline();
  await page.locator('.ed textarea').fill('断网时写的');
  await expect(page.locator('.ed .save')).toHaveText('没存上');
  await expect(page.locator('.lib-unsaved')).toContainText('没存上：Quiet Freight');
  expect(db.at(`${READ}/goodreads-1000002/review`)).toBeNull();
  // The warning stays after the block is closed, and so do the words.
  await page.locator('.ed .fin').click();
  await expect(tile(page, 'Quiet Freight').locator('.say')).toHaveText('断网时写的');
  await expect(page.locator('.lib-unsaved')).toBeVisible();

  await context.setOffline(false);
  db.goOnline();
  await expect(page.locator('.lib-unsaved')).toBeHidden({ timeout: 15_000 });
  expect(db.at(`${READ}/goodreads-1000002/review`)).toBe('断网时写的');
});

test('a refused write keeps the words through a reload, and a retry saves them', async ({ page }) => {
  const db = await stubFirebase(page);
  await page.goto('./library/#read');
  await tile(page, 'Quiet Freight').locator('.op').click();
  db.denyWrites(true);
  await page.locator('.ed textarea').fill('先别丢');
  await page.locator('.ed').getByLabel('1 星').click();
  await expect(page.locator('.ed .save')).toHaveText('没存上');
  await page.reload();
  await expect(tile(page, 'Quiet Freight').locator('.say')).toHaveText('先别丢');
  await expect(page.locator('.lib-unsaved')).toBeVisible();
  await page.locator('.lib-unsaved button').click();
  await expect(page.locator('.lib-unsaved button')).toHaveText('重试');
  db.denyWrites(false);
  await page.locator('.lib-unsaved button').click();
  await expect.poll(() => db.at(`${READ}/goodreads-1000002`)).toMatchObject({ review: '先别丢', rating: 1, title: 'Quiet Freight' });
  await expect(page.locator('.lib-unsaved')).toBeHidden();
});

test('a deleted recommendation stays gone, is not a read book, and can be taken back', async ({ page }) => {
  const errors = watchErrors(page);
  const db = await stubFirebase(page);
  await page.goto('./library/');
  await page.selectOption('#novel', '全部小说');
  await expect(card(page, 'Iron Foundry').locator('.discard')).toHaveCount(0);
  await card(page, 'Iron Foundry').locator('.tog').click();
  await page.locator('.panel .discard').click();
  await expect(page.locator('.panel')).toHaveCount(0);
  await expect(page.locator('.lib-card h2')).toHaveText(['Harbor Ledger']);
  await expect(page.locator('.lib-tabs a')).toHaveText(['推书1', '已读3']);
  await expect(page.locator('.lib-undo')).toContainText('已删掉《Iron Foundry》，不再推荐');
  await expect.poll(() => db.at(`${READ}/discarded--iron-foundry`)).toEqual({ title: 'Iron Foundry', author: 'Martin Hale', rec: 'iron-foundry' });

  await page.locator('.lib-undo button').click();
  await expect(page.locator('.lib-undo')).toBeHidden();
  await expect(card(page, 'Iron Foundry')).toHaveCount(1);
  await expect.poll(() => db.at(`${READ}/discarded--iron-foundry`)).toBeNull();

  await card(page, 'Iron Foundry').locator('.tog').click();
  await page.locator('.panel .discard').click();
  await expect.poll(() => db.at(`${READ}/discarded--iron-foundry`)).not.toBeNull();
  await page.reload();
  await expect(page.locator('.lib-card h2')).toHaveText(['Harbor Ledger']);
  // A deleted book is not suggested as a similar one either.
  await card(page, 'Harbor Ledger').locator('.tog').click();
  await expect(page.locator('.panel .done')).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page.locator('.sim')).toHaveCount(0);
  await page.locator('.lib-tabs a', { hasText: '已读' }).click();
  await expect(page.locator('.rd h3')).toHaveText(['Already Finished Book', 'Lantern Season', 'Quiet Freight']);
  await expect(page.locator('.gone')).toHaveCount(0);

  await page.locator('.lib-tabs a', { hasText: '推书' }).click();
  await page.locator('.gone summary').click();
  await page.locator('.gone .restore').click();
  await expect(card(page, 'Iron Foundry')).toHaveCount(1);
  await expect(page.locator('.gone')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('every read book has sub-scores that she can change, clear and take back', async ({ page }) => {
  const errors = watchErrors(page);
  const db = await stubFirebase(page);
  // Scored only as the read half of Harbor Ledger's comparison.
  db.server(`${READ}/goodreads-1000004`, { title: 'Reference Novel', author: 'Ada Quill', date: '2023-05-01' });
  await page.goto('./library/#read');
  const chart = page.locator('.ed .scores');
  const row = (name: string) => chart.locator(`.row[data-name="${name}"]`);
  const visible = chart.locator('.row:not([hidden]) dt');

  await tile(page, 'Reference Novel').locator('.op').click();
  await expect(visible).toHaveText(['Prose', 'Plot architecture']);
  await expect(row('Plot architecture').locator('b')).toHaveText('9');
  await expect(chart.locator('small')).toHaveText('满分 10，GPT 估计');
  // Nothing can be dragged until 改分 is on.
  await expect(chart.locator('input:visible')).toHaveCount(0);
  await chart.locator('.change').click();
  await expect(visible).toHaveCount(8);
  await row('Prose').locator('input').fill('6');
  await expect(row('Prose').locator('.val')).toHaveText('7.56');
  await row('Romantic tension').locator('input').fill('9.5');
  await expect(page.locator('.ed .save')).toHaveText('已保存');
  await expect.poll(() => db.at(`${READ}/scores--goodreads-1000004`)).toEqual({ title: 'Reference Novel', author: 'Ada Quill', review: 'Prose 6\nRomantic tension 9.5' });
  // The read record itself, and its review, are untouched.
  expect(db.at(`${READ}/goodreads-1000004`)).toEqual({ title: 'Reference Novel', author: 'Ada Quill', date: '2023-05-01' });
  await chart.locator('.change').click();
  await expect(visible).toHaveText(['Prose', 'Plot architecture', 'Romantic tension']);

  // Her scores survive a reload, are not a read book of their own, and show where the book is compared with.
  await page.reload();
  await expect(page.locator('.lib-tabs a')).toHaveText(['推书2', '已读4']);
  await page.locator('.lib-tabs a', { hasText: '推书' }).click();
  await card(page, 'Harbor Ledger').locator('.tog').click();
  await expect(page.locator('.panel .rate .ref')).toHaveText(['6', '9']);
  await page.locator('.lib-tabs a', { hasText: '已读' }).click();
  await tile(page, 'Reference Novel').locator('.op').click();
  await expect(chart.locator('small')).toHaveText('满分 10，GPT 估计，你改过');
  await chart.locator('.change').click();
  await row('Romantic tension').getByRole('button', { name: '清除' }).click();
  await row('Prose').getByRole('button', { name: '还原' }).click();
  await expect(row('Prose').locator('.val')).toHaveText('7.5');
  await expect.poll(() => db.at(`${READ}/scores--goodreads-1000004`)).toBeNull();
  await page.locator('.ed .fin').click();

  // A published estimate names who made it; a book without any score can still be scored.
  await tile(page, 'Lantern Season').locator('.op').click();
  await expect(chart.locator('small')).toHaveText('满分 10，Claude 估计');
  await tile(page, 'Quiet Freight').locator('.op').click();
  await expect(chart.locator('.none')).toBeVisible();
  await chart.locator('.change').click();
  await row('Prose').locator('input').fill('8');
  await expect.poll(() => db.at(`${READ}/scores--goodreads-1000002/review`)).toBe('Prose 8');
  expect(errors).toEqual([]);
});

test('sub-scores go with a book that is put back', async ({ page }) => {
  const db = await stubFirebase(page);
  await page.goto('./library/');
  await finish(page, 'Harbor Ledger');
  const chart = page.locator('.ed .scores');
  await expect(chart.locator('.key')).toContainText('Reference Novel（读过）');
  await chart.locator('.change').click();
  await chart.locator('.row[data-name="Prose"] input').fill('9');
  await expect.poll(() => db.at(`${READ}/scores--harbor-ledger/review`)).toBe('Prose 9');
  page.once('dialog', (dialog) => dialog.accept());
  await page.locator('.back').click();
  await expect.poll(() => db.at(`${READ}/harbor-ledger`)).toBeNull();
  await expect.poll(() => db.at(`${READ}/scores--harbor-ledger`)).toBeNull();
});

test('a book she never read is deleted from the read wall after asking', async ({ page }) => {
  const errors = watchErrors(page);
  const db = await stubFirebase(page);
  await page.goto('./library/#read');
  const before = Object.keys(db.at(READ) as object);
  await tile(page, 'Quiet Freight').locator('.op').click();
  const remove = page.locator('.panel .back');
  await expect(remove).toHaveText('没读过，从已读删掉');

  page.once('dialog', (dialog) => dialog.dismiss());
  await remove.click();
  await expect(tile(page, 'Quiet Freight')).toHaveCount(1);
  expect(Object.keys(db.at(READ) as object)).toEqual(before);

  let asked = '';
  page.once('dialog', (dialog) => { asked = dialog.message(); return dialog.accept(); });
  await remove.click();
  expect(asked).toContain('《Quiet Freight》');
  await expect(tile(page, 'Quiet Freight')).toHaveCount(0);
  await expect.poll(() => Object.keys(db.at(READ) as object).length).toBe(before.length - 1);
  await page.reload();
  await expect(page.locator('.rd h3')).toHaveText(['Already Finished Book', 'Lantern Season']);
  expect(errors).toEqual([]);
});
