// Numbers a draft's paragraphs P1…Pn the way the KB's numbered source views do: every
// non-empty line is a paragraph (blank lines only separate), Markdown headings are skipped.
// Also finds a report's quote inside its paragraph, ignoring whitespace differences.

export interface Para { n: number; label: string; text: string; }

// Imported Writing Desk task exports wrap the actual manuscript in matching UUID markers.
// Keep the stored task intact, but number/edit/copy/send only the explicitly marked body.
export function manuscriptBody(draft: string): string {
  const lines = draft.split(/\r\n|\r|\n/);
  const markers = lines.flatMap((line, index) => {
    const m = /^<<<\s+([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\s+受检正文\s+(开始|结束)\s+>>>$/i.exec(line.trim());
    return m ? [{ index, id: m[1].toLowerCase(), type: m[2] }] : [];
  });
  if (markers.length !== 2 || markers[0].type !== '开始' || markers[1].type !== '结束' ||
      markers[0].id !== markers[1].id) return draft;
  return lines.slice(markers[0].index + 1, markers[1].index).join('\n');
}

export function splitParagraphs(draft: string): Para[] {
  return manuscriptBody(draft).split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter((line) => line && !/^#{1,6}\s/.test(line))
    .map((text, i) => ({ n: i + 1, label: `P${i + 1}`, text }));
}

/** The paragraph number a label like "P12" (or "p 12") names, or 0. */
export function paraNumber(label: string): number {
  const match = /^\s*P\s*(\d+)\s*$/i.exec(label);
  return match ? Number(match[1]) : 0;
}

/** [start, end) of `quote` in `text`, matching across whitespace; null when it is not there. */
export function findQuote(text: string, quote: string): [number, number] | null {
  return quoteRanges(text, quote)[0] ?? null;
}

/** All matches, including overlaps, with whitespace mapped back to the source. */
export function quoteRanges(text: string, quote: string): [number, number][] {
  const wanted = quote.replace(/\s+/g, '');
  if (!wanted) return [];
  const kept: number[] = [];
  let squeezed = '';
  for (let i = 0; i < text.length; i++) if (!/\s/.test(text[i])) { kept.push(i); squeezed += text[i]; }
  const ranges: [number, number][] = [];
  for (let at = squeezed.indexOf(wanted); at >= 0; at = squeezed.indexOf(wanted, at + 1)) {
    ranges.push([kept[at], kept[at + wanted.length - 1] + 1]);
  }
  return ranges;
}

/** Sentence spans include terminal punctuation and its closing quotation marks. */
export function sentenceRanges(text: string): [number, number][] {
  const ranges: [number, number][] = [];
  const endings = /[。！？!?]+[”’」』）】"']*|\.(?=\s|$|[”’"'])[”’"']*/g;
  let start = 0;
  const add = (end: number) => {
    while (start < end && /\s/.test(text[start])) start++;
    if (start < end) ranges.push([start, end]);
    start = end;
  };
  for (const match of text.matchAll(endings)) add(match.index + match[0].length);
  let end = text.length;
  while (end > start && /\s/.test(text[end - 1])) end--;
  add(end);
  return ranges;
}

/** A unique fragment wholly inside one sentence; never chooses between repeated matches. */
export function sentenceQuote(text: string, quote: string) {
  const matches = quoteRanges(text, quote);
  if (matches.length !== 1) return null;
  const match = matches[0];
  const range = sentenceRanges(text).find(([start, end]) => start <= match[0] && match[1] <= end);
  return range ? { range, match } : null;
}
