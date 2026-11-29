// Complete report quotes and fixes together, and validate optional Luna location corrections.
import { paraNumber, sentenceQuote, type Para } from './paragraphs.ts';
import { fixProblem, sentenceDiff } from './diff.ts';
import type { ReportItem } from './report.ts';

export interface QuoteCorrection { index: number; para: string; quote: string }

/** Transfer only original edit runs, each uniquely anchored by its adjacent unchanged characters. */
function mappedFix(quote: string, fix: string, source: string): string | null {
  if (fixProblem(quote, fix)) return null;
  const changes = sentenceDiff(quote, fix);
  const edits: { start: number; end: number; text: string }[] = [];
  for (let i = 0; i < changes.length;) {
    if (changes[i].kind === 'same') { i++; continue; }
    const before = Array.from(changes[i - 1]?.text ?? '').at(-1) ?? '';
    let removed = '', added = '';
    while (i < changes.length && changes[i].kind !== 'same') {
      if (changes[i].kind === 'remove') removed += changes[i].text;
      else added += changes[i].text;
      i++;
    }
    const after = Array.from(changes[i]?.text ?? '')[0] ?? '';
    const needle = before + removed + after;
    if (!needle) return null;
    const at = source.indexOf(needle);
    if (at < 0 || source.indexOf(needle, at + 1) >= 0) return null;
    const start = at + before.length, end = start + removed.length;
    if (edits.length && start < edits.at(-1)!.end) return null;
    edits.push({ start, end, text: added });
  }
  let result = source;
  for (const { start, end, text } of edits.reverse()) result = result.slice(0, start) + text + result.slice(end);
  return fixProblem(source, result) ? null : result;
}

export function locateItem<T extends ReportItem>(paras: Para[], item: T, correction?: QuoteCorrection): T {
  const text = paras[paraNumber(item.para) - 1]?.text;
  const found = text === undefined ? null : sentenceQuote(text, item.quote);
  let para = item.para, quote = item.quote, fix = item.fix;
  if (found && !item.unlocated) {
    const { range: [start, end], match: [a, b] } = found;
    quote = text!.slice(start, end);
    if (fix !== undefined) fix = text!.slice(start, a) + fix + text!.slice(b, end);
  } else {
    const source = typeof correction?.para === 'string' ? paras[paraNumber(correction.para) - 1]?.text : undefined;
    const checked = typeof source === 'string' && typeof correction?.quote === 'string' ? sentenceQuote(source, correction.quote) : null;
    if (!checked || source!.slice(...checked.range) !== correction!.quote) return { ...item, unlocated: true };
    if (item.fix !== undefined) {
      const mapped = mappedFix(item.quote, item.fix, correction!.quote);
      if (mapped === null) return { ...item, unlocated: true };
      fix = mapped;
    }
    para = correction!.para; quote = correction!.quote;
  }
  const problems = item.problems.filter(p => !p.startsWith('fix ') || p === 'fix 应是改好后的完整句子');
  if (fix !== undefined) {
    const problem = fixProblem(quote, fix);
    if (problem && !problems.includes(problem)) problems.push(problem);
  }
  const result = { ...item, para, quote, ...(fix === undefined ? {} : { fix }), problems };
  delete result.unlocated;
  return result;
}
