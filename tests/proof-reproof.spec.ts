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

for (const width of [1280, 390]) {
  test(`${width}px: send another reproof after the root RTDB history has been deleted`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors = watchErrors(page), stub = await stubFirebase(page);
    stub.server(`${book}/${id}`, { id, title, draft, source: 'paste', status: 'done', createdAt: 2,
      checks: { terra: { status: 'done' } }, reports: { 'terra-1': report('terra', JSON.stringify({ items: [items[1]] })) } });
    await page.goto(`book/?book=maritime-story&view=proof&doc=${id}`);
    await expect(page.locator('.pstatus')).toContainText('校验已完成');
    await expect(page.locator('.hist[aria-current=page]')).toContainText('完成');
    const card = page.locator(width < 860 ? '.plist .pitem' : '.pv .pitem');
    await card.getByRole('button', { name: '接受', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'P2 正文', exact: true })).toHaveText('他拿着银钥匙。');
    await card.getByRole('button', { name: '撤销', exact: true }).click();
    expect(stub.at(`${book}/${rootId}`)).toBeNull();
    await page.getByRole('button', { name: '修改稿复校', exact: true }).click();
    await expect(page.locator('[name=model][value=terra]')).toBeChecked();
    await page.getByRole('button', { name: '发送复校', exact: true }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get('doc')).toMatch(/^\d{8}-\d{6}-[0-9a-z]{4}$/);
    const created = new URL(page.url()).searchParams.get('doc')!;
    await expect.poll(() => stub.at(`${book}/${created}/title`)).toBe(`修改稿复校 · 修改稿复校 [复校来源:${rootId},${id}]`);
    expect(stub.at(`${book}/${created}/checks`)).toEqual({ terra: { status: 'queued' } });
    expect(stub.at(`${book}/${created}/draft`)).toBe(draft);
    expect(errors).toEqual([]);
  });

  test(`${width}px: failed dedup is retryable and every model keeps safe accept and undo`, async ({ page, context }) => {
    await page.setViewportSize({ width, height: 900 });
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const errors = watchErrors(page), stub = await stubFirebase(page);
    const failed = JSON.stringify({ dedupCompleted: false, items, summary: '缺少 report-opus-2.json' });
    stub.server(`${book}/${id}`, { id, title, draft, source: 'paste', status: 'failed', createdAt: 2,
      checks: { open: { status: 'failed', attempt: 1, error: '缺少 report-opus-2.json' } },
      reports: { 'open-1': report('open', failed) } });
    await page.goto(`book/?book=maritime-story&view=proof&doc=${id}`);
    await expect(page.locator('.pstatus')).toContainText('失败');
    await expect(page.locator('.pstatus')).not.toContainText('校验已完成');
    await expect(page.locator('.result')).toContainText('report-opus-2.json');
    await expect(page.locator('.pcount')).not.toContainText('没有报告项');
    await expect(page.locator('[data-accept]')).toHaveCount(0);
    await page.getByRole('button', { name: '重新发送', exact: true }).click();
    await expect.poll(() => stub.at(`${book}/${id}/checks/open/status`)).toBe('queued');
    stub.server(`${book}/${id}/status`, 'failed');
    stub.server(`${book}/${id}/checks/open/status`, 'failed');
    await page.getByRole('button', { name: '全部重新发送', exact: true }).click();
    await expect.poll(() => stub.at(`${book}/${id}/status`)).toBe('queued');
    const corrected = { items: [{ ...items[0], para: 'P1', quote: '她把书书拿走。', fix: '她把书书放下。' }, items[1]] };
    for (const check of ['open', 'opus', 'terra']) {
      stub.server(`${book}/${id}/checks/${check}`, { status: 'done', attempt: 1 });
      stub.server(`${book}/${id}/reports/${check}-1`, { ...report(check), parsed: JSON.stringify(corrected) });
    }
    stub.server(`${book}/${id}/status`, 'done');
    const cards = page.locator(width < 860 ? '.plist .pitem' : '.pv .pitem');
    await expect(cards).toHaveCount(6);
    await expect(page.locator('#pp-2 mark')).toHaveText('他拿着铜钥匙。');
    for (const check of ['open', 'opus', 'terra']) {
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
    stub.server(`${book}/${id}/reports/terra-1/parsed`, JSON.stringify(badParsed));
    await expect(cards.locator('.warn').filter({ hasText: '未定位' })).toHaveCount(1);
    await expect(cards.filter({ hasText: '未定位' }).getByRole('button', { name: '接受', exact: true })).toBeDisabled();
    expect(stub.at(`${book}/${id}/draft`)).toBe(draft);
    expect(errors).toEqual([]);
  });
}
