// What the author's GPT reads: index, one file per storyline, and the full foreshadow table.
import assert from 'node:assert/strict';
import test from 'node:test';
import { gptViews } from '../sync/outline/gpt-views.mjs';
import { gptBook, bookTexts, json } from './gpt-views-fixture.mjs';

test('one index, one file per storyline and the foreshadow table', () => {
  assert.deepEqual(Object.keys(gptViews('book', bookTexts())), ['INDEX.md', 'lines/G01.md', 'lines/G02.md', 'foreshadow.md']);
  const { foreshadow, ...withoutTable } = bookTexts();
  assert.deepEqual(Object.keys(gptViews('book', { ...withoutTable, foreshadow: null })), ['INDEX.md', 'lines/G01.md', 'lines/G02.md']);
});

test('index lists storylines by lead section with repository paths, Beats in reveal order and the table entry', () => {
  const index = gptViews('book', bookTexts())['INDEX.md'];
  assert.match(index, /`WRITTEN` = 正文已写；`PLANNED` = 计划/);
  assert.ok(index.indexOf('### 乙') < index.indexOf('### 甲'), 'sections follow participant_order');
  assert.match(index, /\| G01 \| 重逢 \| 乙 × 甲 \| 1 \/ 2 \/ 0 \| `outline-gpt\/book\/lines\/G01\.md` \|/);
  assert.match(index, /### A1-B1 Part 1 · Beat 1：归家\n\n揭示顺序（2 张）：E001（G01）、E002（G01）\n\n备注：Part 1 备注/);
  assert.match(index, /`outline-gpt\/book\/foreshadow\.md`：作者手录的伏笔表，共 2 行（未收 1、已收 1）/);
});

test('storyline view keeps time order per column with status, Beat position, details and sources', () => {
  const line = gptViews('book', bookTexts())['lines/G01.md'];
  assert.match(line, /^# G01 重逢\n\n参与者：乙 × 甲（标志性参与者：甲）/);
  const current = line.slice(line.indexOf('## Current'), line.indexOf('## Combined'));
  assert.ok(current.indexOf('E001') < current.indexOf('E003'));
  assert.match(current, /### E001 · WRITTEN · A1-B1 第 1\/2 位\n\n甲回家。\n\n- 看见乙（C1）\n\n出处：C1/);
  assert.match(current, /### E003 · PLANNED · 未入 Beat/);
  assert.match(line, /## Combined（跨时间层）\n\n（无）/);
  assert.doesNotMatch(line, /U001/, 'merged originals are not separate cards');
  assert.match(gptViews('book', bookTexts())['lines/G02.md'], /### E004 · UNMARKED · A2-B1 第 1\/1 位/);
});

test('foreshadow view lists every non-empty author cell, hidden columns included, in ID order', () => {
  const table = gptViews('book', bookTexts())['foreshadow.md'];
  assert.ok(table.indexOf('## 9') < table.indexOf('## 11'));
  assert.match(table, /## 9\n\n- 埋设章节：C1P2\n- 伏笔／线索内容：怀表\n  第二行\n- 重要程度：高\n- 是否已收：已收\n- 回收方式／揭示内容：藏起的信\n/);
  assert.match(table, /## 11\n\n- 埋设章节：C3\n- 伏笔／线索内容：后埋的\n$/);
});

test('invalid documents are rejected instead of rendered', () => {
  const book = gptBook(); book.plot.storyline_groups[0].time_order.current = [];
  assert.throws(() => gptViews('book', { ...bookTexts(), plot: json(book.plot) }), /时间顺序/);
});
