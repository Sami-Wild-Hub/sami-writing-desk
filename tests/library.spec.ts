// Browser tests for the recommendations on /library/: auth gating, unread filtering, search, novel persistence, panels, and XSS safety.
import { expect, test } from '@playwright/test';
import { stubFirebase, watchErrors } from './stub.ts';

test('home page links to /library/ as 阿毛书屋, and the retired 写作书单 page is gone', async ({ page }) => {
  await page.goto('./');
  const libLink = page.locator('#lib-open');
  await expect(libLink).toHaveText('阿毛书屋');
  await expect(libLink).toHaveAttribute('href', /\/library\/$/);
  await expect(page.getByText('写作书单')).toHaveCount(0);
  expect((await page.request.get('./reading-list/')).status()).toBe(404);
});

test('signed out and pending visitors cannot see any library books', async ({ page }) => {
  await page.goto('./library/');
  await expect(page.locator('#library-auth')).toBeVisible();
  await expect(page.locator('#novel-sign-in')).toBeVisible();
  await expect(page.locator('#library-app')).toBeHidden();
  await expect(page.locator('#library-app')).toBeEmpty();

  await stubFirebase(page, { signedIn: true, member: false });
  await page.goto('./library/');
  await expect(page.locator('#library-auth')).toContainText('等待批准');
  await expect(page.locator('#library-app')).toBeHidden();
  await expect(page.locator('#library-app')).toBeEmpty();
});

test('signed-in member can filter, search, switch novels with persistence, and toggle panels', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  const errors = watchErrors(page);
  await stubFirebase(page);
  await page.route('https://example.com/covers/*', (route) => route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="188" height="284"/>' }));

  await page.goto('./library/');
  await expect(page.locator('#library-auth')).toBeHidden();
  await expect(page.locator('.lib-bar h1')).toHaveText('阿毛书屋');
  await expect(page.locator('.lib-lang a')).toHaveText(['英文', '中文']);
  await expect(page.locator('.lib-lang a[aria-current="page"]')).toHaveText('英文');
  await expect(page.locator('.lib-tabs a')).toHaveText(['推书2', '已读3']);

  // Default novel is first novel (潮汐旧约): shows Harbor Ledger, hides Already Finished Book (it has a read record).
  await expect(page.locator('.lib-card')).toHaveCount(1);
  await expect(page.locator('.lib-card h2')).toHaveText(['Harbor Ledger']);
  await expect(page.getByText('Already Finished Book')).toHaveCount(0);

  // Non-https links are stripped; https link remains.
  const links = page.locator('.lib-card .links a');
  await expect(links).toHaveCount(1);
  await expect(links.first()).toHaveText('Amazon');
  await expect(links.first()).toHaveAttribute('href', 'https://example.com/harbor-ledger');

  // everyday research is not a novel: it is listed after the novels, without 《》, and its books can also belong to a novel.
  await expect(page.locator('#novel option')).toHaveText(['《潮汐旧约》', '《灰铁之城》', 'everyday research', '全部小说']);
  await page.selectOption('#novel', 'everyday research');
  await expect(page.locator('.lib-card h2')).toHaveText(['Iron Foundry']);
  await page.selectOption('#novel', '灰铁之城');
  await expect(page.locator('.lib-card')).toHaveCount(2);

  // Switch novel to 全部小说 -> shows both unread books, still hides read book, and persists in localStorage.
  await page.selectOption('#novel', '全部小说');
  await expect(page.locator('.lib-card')).toHaveCount(2);
  await expect(page.evaluate(() => localStorage.getItem('library-novel'))).resolves.toBe('全部小说');

  await page.reload();
  await expect(page.locator('#novel')).toHaveValue('全部小说');
  await expect(page.locator('.lib-card')).toHaveCount(2);

  // Filter by 书架 = 类型文学 -> only Iron Foundry.
  await page.locator('#f input[data-k="书架"][value="类型文学"]').check();
  await expect(page.locator('.lib-card')).toHaveCount(1);
  await expect(page.locator('.lib-card h2')).toHaveText(['Iron Foundry']);
  await page.locator('#f input[data-k="书架"][value="类型文学"]').uncheck();
  await expect(page.locator('.lib-card')).toHaveCount(2);

  // No 语言 filter; 篇幅 follows 书架: 280 pages is short, exactly 500 is long, and no book is 中.
  await expect(page.locator('#f legend', { hasText: '语言' })).toHaveCount(0);
  await expect(page.locator('#f fieldset').nth(1).locator('legend')).toHaveText('篇幅');
  const lengths = page.locator('#f input[data-k="篇幅"]');
  await expect(lengths).toHaveCount(2);
  await lengths.nth(0).check();
  await expect(page.locator('.lib-card h2')).toHaveText(['Harbor Ledger']);
  await expect(page.locator('.lib-card .by')).toContainText('280 页');
  await lengths.nth(0).uncheck();
  await lengths.nth(1).check();
  await expect(page.locator('.lib-card h2')).toHaveText(['Iron Foundry']);
  await expect(page.locator('.lib-card .aw')).toContainText('4.10 53,210 人评分');
  await lengths.nth(1).uncheck();
  await expect(page.locator('.lib-card')).toHaveCount(2);

  // Search by author.
  await page.fill('#lib-search', 'Clara');
  await expect(page.locator('.lib-card')).toHaveCount(1);
  await expect(page.locator('.lib-card h2')).toHaveText(['Harbor Ledger']);
  await page.fill('#lib-search', '');
  await expect(page.locator('.lib-card')).toHaveCount(2);

  // Expand and collapse detail panel; verify escaped HTML content does not execute or inject elements.
  // Each shelf has its own ground and motif.
  const heads = await page.locator('.lib-card').evaluateAll((cards) => cards.map((card) => {
    const { backgroundColor, backgroundImage } = getComputedStyle(card, '::before');
    return `${backgroundColor} ${backgroundImage}`;
  }));
  expect(new Set(heads).size).toBe(2);
  for (const head of heads) expect(head).toContain('url(');

  const harborCard = page.locator('.lib-card', { has: page.locator('h2', { hasText: 'Harbor Ledger' }) });
  await harborCard.locator('.tog').click();
  const panel = page.locator('.panel');
  await expect(panel).toBeVisible();
  await expect(harborCard.locator('.tog')).toHaveText('收起');
  await expect(panel).toContainText('GPT 分项评分');
  await expect(panel).toContainText('Reference Novel（读过）');
  await expect(panel).toContainText('HTML <script>test</script>');
  await expect(panel).toContainText('Escaped <img src=x onerror=alert(1)> text.');
  await expect(panel.locator('script')).toHaveCount(0);
  await expect(panel.locator('.cols img')).toHaveCount(0);
  await expect(panel.locator('a')).toHaveAttribute('href', 'https://chatgpt.com/c/chat-sample-1');

  await harborCard.locator('.tog').click();
  await expect(panel).toHaveCount(0);
  await expect(harborCard.locator('.tog')).toHaveText('展开');

  // On a phone the panel also closes from its bottom button and returns to the card.
  await page.setViewportSize({ width: 390, height: 700 });
  await harborCard.locator('.tog').click();
  await panel.locator('.shut').click();
  await expect(panel).toHaveCount(0);
  await expect(harborCard.locator('.tog')).toHaveText('展开');
  await expect(harborCard.locator('.tog')).toBeInViewport();

  // The phone filters slide in from the left-edge tab, which shows how many are active.
  const tab = page.locator('.lib-ftab');
  const shelf = page.locator('#f input[data-k="书架"][value="类型文学"]');
  await expect(shelf).toBeHidden();
  await tab.click();
  await shelf.check();
  await expect(page.locator('.lib-card')).toHaveCount(1);
  await expect(tab).toHaveText('筛选1');
  await page.mouse.click(370, 400);
  await expect(shelf).toBeHidden();
  expect(errors).toEqual([]);
});

test('on a phone an open panel keeps its scroll position when the address bar resizes the window', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 420 });
  await stubFirebase(page);
  await page.goto('./library/');
  await page.locator('.lib-card .tog').first().click();
  await expect(page.locator('.panel')).toBeVisible();
  await page.evaluate(() => {
    document.querySelector('.panel')!.setAttribute('data-kept', '');
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
  });
  const before = await page.evaluate(() => window.scrollY);
  await page.setViewportSize({ width: 390, height: 400 });
  await page.waitForTimeout(300);
  await expect(page.locator('.panel[data-kept]')).toHaveCount(1);
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(before - 1);
});

test('a similar book opens right after the card it was found from, even when the filters hide it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await stubFirebase(page);
  await page.goto('./library/');
  await expect(page.locator('.lib-card h2')).toHaveText(['Harbor Ledger']);
  await page.locator('.lib-card .tog').click();
  // Iron Foundry belongs to the other novel; the finished book is never suggested.
  await expect(page.locator('.sim b')).toHaveText(['Iron Foundry']);
  await page.locator('.sim').click();
  await expect(page.locator('.lib-card h2')).toHaveText(['Harbor Ledger', 'Iron Foundry']);
  await expect(page.locator('.panel')).toHaveCount(1);
  await expect(page.locator('.panel')).toHaveAttribute('aria-label', 'Iron Foundry');
  await expect(page.locator('.lib-card .tog')).toHaveText(['展开', '收起']);
  await expect(page.locator('.sim b')).toHaveText(['Harbor Ledger']);
  // Going back moves the card that is already there instead of adding a second one.
  await page.locator('.sim').click();
  await expect(page.locator('.lib-card h2')).toHaveText(['Iron Foundry', 'Harbor Ledger']);
  await page.fill('#lib-search', 'Clara');
  await expect(page.locator('.lib-card h2')).toHaveText(['Harbor Ledger']);
});

test('on a 390px phone cards stay compact until tapped, show score in head, and do not jump past revealed details', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const errors = watchErrors(page);
  await stubFirebase(page);
  await page.route('https://example.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: 'ok' }));
  await page.goto('./library/');
  await page.selectOption('#novel', '全部小说');

  const harbor = page.locator('.lib-card', { has: page.locator('h2', { hasText: 'Harbor Ledger' }) });
  const foundry = page.locator('.lib-card', { has: page.locator('h2', { hasText: 'Iron Foundry' }) });

  // Collapsed: tags, awards, links, and second reason paragraph are hidden; score is in head without placeholder when absent.
  await expect(harbor.locator('.tags')).toBeHidden();
  await expect(harbor.locator('.aw')).toBeHidden();
  await expect(harbor.locator('.links')).toBeHidden();
  await expect(harbor.locator('.why p').nth(1)).toBeHidden();
  await expect(harbor.locator('.why p').first()).toBeVisible();
  await expect(harbor.locator('.score')).toHaveCount(0);
  await expect(foundry.locator('.score')).toBeVisible();
  await expect(foundry.locator('.score strong')).toHaveText('4.10');
  await expect(foundry.locator('.score small')).toHaveText('Goodreads 5.3 万人');

  // Toggle arrow has >= 44px hit target and keeps accessible text; header motif is removed.
  const togBox = await harbor.locator('.tog').boundingBox();
  expect(togBox!.width).toBeGreaterThanOrEqual(44);
  expect(togBox!.height).toBeGreaterThanOrEqual(44);
  await expect(harbor.locator('.tog')).toHaveText('展开');
  const motif = await harbor.evaluate((card) => getComputedStyle(card, '::before').backgroundImage);
  expect(motif).toBe('none');

  // Tapping card text expands it without scrolling past the newly revealed details.
  await harbor.locator('.why p').first().click();
  await expect(harbor.locator('.tog')).toHaveText('收起');
  await expect(harbor.locator('.why p').nth(1)).toBeVisible();
  await expect(harbor.locator('.aw')).toBeVisible();
  await expect(harbor.locator('.tags')).toBeVisible();
  await expect(harbor.locator('.links')).toBeVisible();
  await expect(page.locator('.panel')).toBeVisible();
  await expect(harbor.locator('.why p').nth(1)).toBeInViewport();
  await expect(harbor.locator('.aw')).toBeInViewport();
  await expect(harbor.locator('.tags')).toBeInViewport();

  // Clicking a link inside the card does not toggle (collapse) it.
  const popupPromise = page.waitForEvent('popup');
  await harbor.locator('.links a').first().click();
  const popup = await popupPromise;
  await popup.close();
  await expect(harbor.locator('.tog')).toHaveText('收起');
  await expect(page.locator('.panel')).toBeVisible();

  // Expanding a rated card without awards hides .aw so the score is not repeated.
  await foundry.locator('h2').click();
  await expect(foundry.locator('.tog')).toHaveText('收起');
  await expect(foundry.locator('.aw')).toBeHidden();
  await expect(foundry.locator('.tags')).toBeVisible();
  expect(errors).toEqual([]);
});
