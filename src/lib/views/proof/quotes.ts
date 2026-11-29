// Complete report quotes and fixes together, and validate optional Luna location corrections.
import { paraNumber, sentenceQuote, type Para } from './paragraphs.ts';
import { fixProblem } from './diff.ts';
import type { ReportItem } from './report.ts';

export interface QuoteCorrection { index: number; para: string; quote: string; fix?: string }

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
    if (!checked || source!.slice(...checked.range) !== correction!.quote ||
        (item.fix !== undefined && fixProblem(correction!.quote, correction!.fix))) return { ...item, unlocated: true };
    para = correction!.para; quote = correction!.quote;
    if (item.fix !== undefined) fix = correction!.fix;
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
