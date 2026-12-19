// Reproof after root deletion, deduplication failures, and whole-sentence edits on both layouts.
import { expect, test } from '@playwright/test';
import { stubFirebase, watchErrors } from './stub.ts';

const rootId = '20261128-010151-aa91', id = '20261128-010152-aa92';
const book = '/households/novel-stub-house/proofdesk/maritime-story';
const draft = '他把书书放下。她把书书拿走。\n他拿着铜钥匙。';
const title = `修改稿复校 [复校来源:${rootId}]`;
const items = [
  { para: 'P1', quote: '书书', fix: '书', kind: '文字', issue: '重复字', evidence: [] },
  { para: 'P2', quote: '铜钥匙', fix: '银钥匙', kind: '文字', issue: '改钥匙', evidence: [] },
];
const raw = JSON.stringify({ dedupCompleted: true, items });
const report = (check: string, text = raw) => ({ id: `${check}-1`, check, attempt: 1, createdAt: 1, report: text });

test('failed report history stays rejected through single/all resend and a later successful attempt', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const errors = watchErrors(page), stub = await stubFirebase(page);
  const old = JSON.stringify({ items: [items[1]], summary: '旧成功报告' });
  const rejected = JSON.stringify({ dedupCompleted: false, items, summary: '缺少 report-opus-2.json' });
  const failure = { status: 'failed', attempt: 2, error: '缺少 report-opus-2.json' };
  stub.server(`${book}/${id}`, { id, title, draft, source: 'paste', status: 'failed', createdAt: 2,
    checks: { opus: failure }, reports: {
      'opus-1': { ...report('opus', old), parsed: old },
      'opus-2': { ...report('opus', rejected), id: 'opus-2', attempt: 2, createdAt: 2 },
    } });
  await page.goto(`book/?book=maritime-story&view=proof&doc=${id}`);
  const rejectedView = async () => {
    await expect(page.locator('.result > .perr')).toContainText('report-opus-2.json');
    await expect(page.locator('.result > .perr')).toContainText('第 2 次');
    await expect(page.locator('.pcount')).toHaveText('校验未完成。');
    await expect(page.locator('.pitem, [data-accept]')).toHaveCount(0);
    await page.locator('.raw[data-report="opus-2"] summary').click();
    await expect(page.locator('.raw[data-report="opus-2"] pre')).toHaveText(rejected);
  };
  await rejectedView();
  for (const name of ['重新发送', '全部重新发送']) {
    await page.getByRole('button', { name, exact: true }).click();
    await expect.poll(() => stub.at(`${book}/${id}/checks/opus/status`)).toBe('queued');
    await page.locator('button[data-report="opus-1"]').click();
    await expect(page.locator('.pv [data-accept]')).toBeEnabled();
    await page.locator('button[data-report="opus-2"]').click();
    await rejectedView();
    if (name === '重新发送') {
      stub.server(`${book}/${id}/checks/opus`, failure);
      stub.server(`${book}/${id}/status`, 'failed');
    }
  }
  stub.server(`${book}/${id}/reports/opus-3`, { ...report('opus'), id: 'opus-3', attempt: 3, createdAt: 3, parsed: raw });
  stub.server(`${book}/${id}/checks/opus`, { status: 'done', attempt: 3 });
  stub.server(`${book}/${id}/status`, 'done');
  await page.locator('button[data-report="opus-3"]').click();
  await expect(page.locator('.pcount')).toContainText('2 条反馈');
  await page.locator('button[data-report="opus-2"]').click();
  await rejectedView();
  await page.locator('button[data-report="opus-1"]').click();
  await page.locator('.pv [data-accept]').click();
  await expect(page.getByRole('textbox', { name: 'P2 正文', exact: true })).toHaveText('他拿着银钥匙。');
  expect(errors).toEqual([]);
});

for (const width of [1280, 390]) {
  test(`${width}px: send another reproof after the root RTDB history has been deleted`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors = watchErrors(page), stub = await stubFirebase(page);
    stub.server(`${book}/${id}`, { id, title, draft, source: 'paste', status: 'done', createdAt: 2,
      checks: { astra: { status: 'done' } }, reports: {
        'astra-1': { ...report('astra', JSON.stringify({ items: [items[1]] })), parsed: JSON.stringify({ items: [items[1]] }) },
      } });
    await page.goto(`book/?book=maritime-story&view=proof&doc=${id}`);
    await expect(page.locator('.pstatus')).toContainText('校验已完成');
    await expect(page.locator('.hist[aria-current=page]')).toContainText('完成');
    const card = page.locator(width < 860 ? '.plist .pitem' : '.pv .pitem');
    await card.getByRole('button', { name: '接受', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'P2 正文', exact: true })).toHaveText('他拿着银钥匙。');
    await card.getByRole('button', { name: '撤销', exact: true }).click();
    expect(stub.at(`${book}/${rootId}`)).toBeNull();
    await page.getByRole('button', { name: '修改稿复校', exact: true }).click();
    await expect(page.locator('[name=model][value=astra]')).toBeChecked();
    await page.getByRole('button', { name: '发送复校', exact: true }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get('doc')).toMatch(/^\d{8}-\d{6}-[0-9a-z]{4}$/);
    const created = new URL(page.url()).searchParams.get('doc')!;
    await expect.poll(() => stub.at(`${book}/${created}/title`)).toBe(`修改稿复校 · 修改稿复校 [复校来源:${rootId},${id}]`);
    expect(stub.at(`${book}/${created}/checks`)).toEqual({ astra: { status: 'queued' } });
    expect(stub.at(`${book}/${created}/draft`)).toBe(draft);
    expect(errors).toEqual([]);
  });

  test(`${width}px: failed dedup is retryable and every model keeps safe accept and undo`, async ({ page, context }) => {
    await page.setViewportSize({ width, height: 900 });
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const errors = watchErrors(page), stub = await stubFirebase(page);
    const failed = JSON.stringify({ dedupCompleted: false, items, summary: '缺少 report-opus-2.json' });
    stub.server(`${book}/${id}`, { id, title, draft, source: 'paste', status: 'failed', createdAt: 2,
      checks: { opus: { status: 'failed', attempt: 1, error: '缺少 report-opus-2.json' } },
      reports: { 'opus-1': report('opus', failed) } });
    await page.goto(`book/?book=maritime-story&view=proof&doc=${id}`);
    await expect(page.locator('.pstatus')).toContainText('失败');
    await expect(page.locator('.pstatus')).not.toContainText('校验已完成');
    await expect(page.locator('.result')).toContainText('report-opus-2.json');
    await expect(page.locator('.pcount')).not.toContainText('没有报告项');
    await expect(page.locator('[data-accept]')).toHaveCount(0);
    await page.getByRole('button', { name: '重新发送', exact: true }).click();
    await expect.poll(() => stub.at(`${book}/${id}/checks/opus/status`)).toBe('queued');
    stub.server(`${book}/${id}/status`, 'failed');
    stub.server(`${book}/${id}/checks/opus/status`, 'failed');
    await page.getByRole('button', { name: '全部重新发送', exact: true }).click();
    await expect.poll(() => stub.at(`${book}/${id}/status`)).toBe('queued');
    const corrected = { items: [{ ...items[0], para: 'P1', quote: '她把书书拿走。', fix: '她把书书放下。' }, items[1]] };
    for (const check of ['opus', 'astra', 'neon']) {
      stub.server(`${book}/${id}/checks/${check}`, { status: 'done', attempt: 1 });
      stub.server(`${book}/${id}/reports/${check}-1`, { ...report(check), parsed: JSON.stringify(corrected) });
    }
    stub.server(`${book}/${id}/status`, 'done');
    const cards = page.locator(width < 860 ? '.plist .pitem' : '.pv .pitem');
    await expect(cards).toHaveCount(6);
    await expect(page.locator('#pp-2 mark')).toHaveText('他拿着铜钥匙。');
    for (const check of ['opus', 'astra', 'neon']) {
      const card = cards.filter({ hasText: '重复字' }).filter({ has: page.locator(`[data-accept^='["${check}"']`) });
      await expect(card.locator('blockquote')).toHaveText('她把书书拿走。');
      await card.getByRole('button', { name: '接受', exact: true }).click();
      await expect(page.getByRole('textbox', { name: 'P1 正文', exact: true })).toHaveText('他把书书放下。她把书拿走。');
      await card.getByRole('button', { name: '撤销', exact: true }).click();
    }
    await cards.filter({ hasText: '改钥匙' }).first().getByRole('button', { name: '接受', exact: true }).click();
    await page.reload();
    await expect(page.getByRole('textbox', { name: 'P2 正文', exact: true })).toHaveText('他拿着银钥匙。');
    await page.getByRole('button', { name: '复制正文', exact: true }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('他拿着银钥匙。');
    const badParsed = { items: [{ ...items[0], para: 'P99', quote: '编造句。', fix: '编造句！' }] };
    stub.server(`${book}/${id}/reports/neon-1/parsed`, JSON.stringify(badParsed));
    await expect(cards.locator('.warn').filter({ hasText: '未定位' })).toHaveCount(1);
    await expect(cards.filter({ hasText: '未定位' }).getByRole('button', { name: '接受', exact: true })).toBeDisabled();
    expect(stub.at(`${book}/${id}/draft`)).toBe(draft);
    expect(errors).toEqual([]);
  });
}

test('a recheck starts at 只查文字, can switch to 查所有, and a recheck of it keeps that scope', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const errors = watchErrors(page), stub = await stubFirebase(page);
  const parsed = JSON.stringify({ items: [items[1]] });
  stub.server(`${book}/${id}`, { id, title, draft, source: 'paste', status: 'done', createdAt: 2,
    checks: { opus: { status: 'done' } }, reports: { 'opus-1': { ...report('opus', parsed), parsed } } });
  await page.goto(`book/?book=maritime-story&view=proof&doc=${id}`);
  await expect(page.locator('.phead .meta')).toContainText('只查文字');
  await page.getByRole('button', { name: '修改稿复校', exact: true }).click();
  const toggle = page.getByRole('checkbox', { name: '只查文字' });
  await expect(toggle).toBeChecked();
  await expect(page.locator('[data-scope-hint]')).toContainText('机械错误、语病、错别字');
  await expect(page.locator('[name=skipProse]')).toHaveCount(0);
  await toggle.uncheck();
  await expect(page.locator('[data-scope-hint]')).toContainText('完整 MC');
  await page.reload();
  await expect(page.getByRole('checkbox', { name: '只查文字' })).not.toBeChecked();
  await page.getByRole('button', { name: '发送复校', exact: true }).click();
  await expect.poll(() => new URL(page.url()).searchParams.get('doc')).not.toBe(id);
  const created = new URL(page.url()).searchParams.get('doc')!;
  await expect.poll(() => stub.at(`${book}/${created}/title`)).toBe(`修改稿复校 · 修改稿复校 [查所有] [复校来源:${rootId},${id}]`);
  expect(stub.at(`${book}/${created}/skipProse`)).toBe(false);
  await expect(page.locator('.phead h2')).toHaveText('修改稿复校 · 修改稿复校');
  await expect(page.locator('.phead .meta')).toContainText('查所有');
  await expect(page.locator('.pstep')).toContainText('完整 MC，旧报告去重');
  await expect(page.locator('.hist[aria-current=page]')).toContainText('查所有');
  stub.server(`${book}/${created}/status`, 'done');
  stub.server(`${book}/${created}/checks/opus`, { status: 'done' });
  stub.server(`${book}/${created}/reports/opus-1`, { ...report('opus', raw), parsed: raw });
  await page.getByRole('button', { name: '修改稿复校', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: '只查文字' })).not.toBeChecked();
  await page.getByRole('button', { name: '取消复校', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: '只查文字' })).not.toBeChecked();
  await expect(page.getByRole('button', { name: '发送校稿', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
