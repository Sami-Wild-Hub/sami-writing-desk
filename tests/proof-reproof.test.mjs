// Reproof completion and safe whole-sentence quote handling at the shared report boundary.
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseReport, placeItems, readStoredReport } from '../src/lib/views/proof/report.ts';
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
  const corrections = [{ index: 0, para: 'P1', quote: '她把书书拿走。', fix: '她把书书放下。', issue: 'overwrite' }];
  const read = parseReport(raw(), { draft, corrections });
  assert.equal(read.report.items[0].quote, corrections[0].quote);
  assert.equal(read.report.items[0].fix, '她把书拿走。');
  assert.equal(read.report.items[0].issue, item.issue);
  for (const quote of ['书书', '她把书书拿走！', '完全编造的原句。']) {
    const bad = parseReport(raw(), { draft, corrections: [{ ...corrections[0], quote }] });
    assert.equal(bad.report.items[0].quote, item.quote);
    assert.equal(bad.report.items[0].unlocated, true);
  }
});

test('location alone maps original edits, including a copied typo outside the edit', () => {
  for (const [quote, fix, source, expected] of [
    ['书书', '书', '她把书书拿走。', '她把书拿走。'],
    ['她把书书拿去。', '她把书拿去。', '她把书书拿走。', '她把书拿走。'],
    ['他又又来了😀。', '他又来了😀！', '她又又来了😀。', '她又来了😀！'],
  ]) {
    const read = parseReport(raw({ items: [{ ...item, quote, fix }] }), {
      draft: source, corrections: [{ index: 0, para: 'P1', quote: source }],
    });
    assert.equal(read.report.items[0].fix, expected);
    assert.equal(read.report.items[0].unlocated, undefined);
    assert.equal(replacement(source, read.report.items[0], false).text, expected);
  }
});

test('unmappable original edits retain all feedback and disable acceptance', () => {
  for (const quote of ['她把书拿走。', '她把书书书拿走。']) {
    const read = parseReport(raw(), { draft: quote, corrections: [{ index: 0, para: 'P1', quote, fix: '她把书放下。' }] });
    assert.equal(read.report.items[0].unlocated, true);
    assert.equal(read.report.items[0].quote, item.quote);
    assert.equal(read.report.items[0].fix, item.fix);
    assert.equal(read.report.items[0].issue, item.issue);
    assert.match(replacement(quote, read.report.items[0], false).reason, /未定位/);
  }
});

test('failed deduplication never renders unchecked opinions or a no-issues result', () => {
  const report = raw({ dedupCompleted: false, summary: '缺少 report-opus-2.json' });
  const record = { title, draft: '他把书书放下。', status: 'failed', checks: { open: { status: 'failed', attempt: 1, error: '缺少 report-opus-2.json' } },
    reports: { 'open-1': { id: 'open-1', check: 'open', attempt: 1, createdAt: 1, report } } };
  const html = resultHtml(splitParagraphs(record.draft), record, {}, 'all');
  assert.match(html, /report-opus-2.json/);
  assert.doesNotMatch(html, /没有报告项|class="issue"|data-accept=/);
});

test('rejected reports stay rejected after resend and later completion when selected from history', () => {
  for (const items of [[], [item]]) {
    const report = raw({ dedupCompleted: false, items, summary: '缺少 report-opus-2.json' });
    const accepted = raw({ summary: '旧成功意见' });
    const record = { title, draft: '他把书书放下。', status: 'failed',
      checks: { open: { status: 'failed', attempt: 2, error: '缺少 report-opus-2.json' } },
      reports: {
        'open-1': { id: 'open-1', check: 'open', attempt: 1, createdAt: 1, report: accepted, parsed: accepted },
        'open-2': { id: 'open-2', check: 'open', attempt: 2, createdAt: 2, report },
      } };
    for (const status of ['failed', 'queued', 'sending', 'sent', 'done']) {
      record.status = status;
      record.checks.open = { status, attempt: status === 'failed' || status === 'queued' ? 2 : 3 };
      if (status === 'done') record.reports['open-3'] = {
        id: 'open-3', check: 'open', attempt: 3, createdAt: 3, report: raw({ dedupCompleted: true }), parsed: raw(),
      };
      const html = resultHtml(splitParagraphs(record.draft), record, { open: 'open-2' }, 'all');
      assert.match(html, /report-opus-2.json/);
      assert.match(html, /<details class="raw" data-report="open-2"/);
      assert.doesNotMatch(html, /没有报告项|class="issue"|data-accept=/);
      assert.equal(readStoredReport(report, record).ok, false);
      assert.match(resultHtml(splitParagraphs(record.draft), record, { open: 'open-1' }, 'all'), /data-accept=/);
    }
  }
});

test('a readable reply without watcher acceptance remains unavailable', () => {
  assert.deepEqual(readStoredReport(raw(), { draft: '他把书书放下。' }), { ok: false, error: '此报告未通过验收。' });
});

test('stored reproof uses saved completion and preserves old feedback without dedupCompleted', () => {
  const report = raw({ summary: '旧复校意见' });
  const record = { title, draft: '他把书书放下。', status: 'done', checks: { open: { status: 'done' }, opus: { status: 'done' } },
    reports: { 'open-1': { id: 'open-1', check: 'open', attempt: 1, createdAt: 1, report, parsed: report } } };
  const progress = statusHtml(record);
  assert.match(progress, /校验已完成|st-done/);
  assert.doesNotMatch(progress, /st-failed/);
  assert.match(progress, /全部重新发送/);
  assert.match(progress, /data-resend="opus"/);
  assert.doesNotMatch(progress, /data-resend="open"/);
  assert.match(historyHtml([record], '', () => '#'), /完成/);
  const html = resultHtml(splitParagraphs(record.draft), record, {}, 'all');
  assert.match(html, /class="issue"|data-accept=/);
  assert.match(html, /旧复校意见/);
  assert.equal(readStoredReport(report, { title, draft: record.draft }, report).ok, true);
});

test('a failed resend leaves the earlier completed reproof available', () => {
  const report = raw({ summary: '旧复校意见' });
  const record = { title, draft: '他把书书放下。', status: 'failed', checks: { open: { status: 'failed', attempt: 2, error: '缺少来源' } },
    reports: {
      'open-1': { id: 'open-1', check: 'open', attempt: 1, createdAt: 1, report, parsed: report },
      'open-2': { id: 'open-2', check: 'open', attempt: 2, createdAt: 2, report: raw({ dedupCompleted: false }) },
    } };
  assert.doesNotMatch(resultHtml(splitParagraphs(record.draft), record, {}, 'all'), /class="issue"|data-accept=/);
  const prior = resultHtml(splitParagraphs(record.draft), record, { open: 'open-1' }, 'all');
  assert.match(prior, /class="issue"/);
  assert.match(prior, /data-accept=/);
});
