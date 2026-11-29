// Reproof completion and safe whole-sentence quote handling at the shared report boundary.
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseReport, placeItems } from '../src/lib/views/proof/report.ts';
import { splitParagraphs } from '../src/lib/views/proof/paragraphs.ts';
import { replacement } from '../src/lib/views/proof/edit.ts';
import { resultHtml, statusHtml, historyHtml } from '../src/lib/views/proof/render.ts';

const title = '复校 [复校来源:20261128-010151-aa91]';
const item = { para: 'P1', quote: '书书', fix: '书', kind: '文字', issue: '重复字', evidence: [] };
const raw = (fields = {}) => JSON.stringify({ items: [item], ...fields });

test('reproof requires explicit successful deduplication and retains the missing-source reason', () => {
  for (const dedupCompleted of [undefined, false, 'true']) {
    const read = parseReport(raw({ dedupCompleted, summary: '缺少来源 report-opus-2.json' }), { title });
    assert.equal(read.ok, false);
    assert.match(read.error, /report-opus-2.json/);
  }
  assert.equal(parseReport(raw({ dedupCompleted: true, items: [] }), { title }).ok, true);
  assert.equal(parseReport(raw()).ok, true);
});

test('a unique fragment expands quote and fix to the original whole sentence', () => {
  const draft = '前句。他把书书放下。后句。';
  const read = parseReport(raw(), { draft });
  assert.equal(read.ok, true);
  const normalized = read.report.items[0];
  assert.equal(normalized.quote, '他把书书放下。');
  assert.equal(normalized.fix, '他把书放下。');
  assert.equal(replacement(draft, normalized, false).text, '前句。他把书放下。后句。');
  assert.equal(replacement('前句。他把书放下。后句。', normalized, true).text, draft);
  assert.deepEqual(placeItems(splitParagraphs(draft), read.report.items)[0].range, [3, 10]);
});

test('ambiguous or absent quotes stay visible and cannot replace fragments', () => {
  for (const draft of ['他把书书放下。她把书书拿走。', '他把书放下。']) {
    const read = parseReport(raw(), { draft });
    const unresolved = read.report.items[0];
    assert.equal(unresolved.quote, item.quote);
    assert.equal(unresolved.unlocated, true);
    assert.match(replacement(draft, unresolved, false).reason, /未定位/);
    assert.equal(placeItems(splitParagraphs(draft), [unresolved])[0].range, null);
  }
  assert.ok(replacement('他把书书放下。', item, false).reason);
});

test('Luna corrections are mechanically checked and cannot change the opinion', () => {
  const draft = '他把书书放下。她把书书拿走。';
  const corrections = [{ index: 0, para: 'P1', quote: '她把书书拿走。', fix: '她把书拿走。', issue: 'overwrite' }];
  const read = parseReport(raw(), { draft, corrections });
  assert.equal(read.report.items[0].quote, corrections[0].quote);
  assert.equal(read.report.items[0].fix, corrections[0].fix);
  assert.equal(read.report.items[0].issue, item.issue);
  for (const quote of ['书书', '她把书书拿走！', '完全编造的原句。']) {
    const bad = parseReport(raw(), { draft, corrections: [{ ...corrections[0], quote }] });
    assert.equal(bad.report.items[0].quote, item.quote);
    assert.equal(bad.report.items[0].unlocated, true);
  }
});

test('failed deduplication never renders unchecked opinions or a no-issues result', () => {
  const report = raw({ dedupCompleted: false, summary: '缺少 report-opus-2.json' });
  const record = { title, draft: '他把书书放下。', status: 'failed', checks: { open: { status: 'failed' } },
    reports: { 'open-1': { id: 'open-1', check: 'open', attempt: 1, createdAt: 1, report } } };
  const html = resultHtml(splitParagraphs(record.draft), record, {}, 'all');
  assert.match(html, /report-opus-2.json/);
  assert.doesNotMatch(html, /没有报告项|class="issue"|data-accept=/);
});

test('a saved false success cannot show completed reproof progress', () => {
  const report = raw({ dedupCompleted: false, items: [], summary: '缺少 report-opus-2.json' });
  const record = { title, draft: '他把书书放下。', status: 'done', checks: { open: { status: 'done' } },
    reports: { 'open-1': { id: 'open-1', check: 'open', attempt: 1, createdAt: 1, report } } };
  const progress = statusHtml(record);
  assert.doesNotMatch(progress, /校验已完成|st-done/);
  assert.match(progress, /st-failed/);
  assert.match(progress, /report-opus-2.json/);
  assert.match(progress, /全部重新发送/);
  assert.match(progress, /data-resend="open"/);
  assert.match(historyHtml([record], '', () => '#'), /失败/);
  record.reports['open-1'].report = raw({ dedupCompleted: true, items: [] });
  assert.match(statusHtml(record), /校验已完成/);
});
