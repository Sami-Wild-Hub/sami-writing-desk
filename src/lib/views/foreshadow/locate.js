// Find which paragraph of a chapter a foreshadow quote was copied from, so the quote can link to it
// when 埋设章节 names only the chapter. Nothing is written back: the author's cell stays as typed.
// Reads: compiled chapter pages source/C<n>.md through the book host (HTML)

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = text => text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (all, code) =>
  code[0] === '#' ? String.fromCodePoint(code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : Number(code.slice(1)))
    : ENTITIES[code.toLowerCase()] ?? all);

// Compiled chapter HTML (`<p><a id="p3"></a>[P3] …</p>`) → numbered paragraph texts.
/** @param {string} html @returns {{ n: number, text: string }[]} */
export function chapterParagraphs(html) {
  return [...html.matchAll(/<p\b[^>]*>\s*<a id="p(\d+)"><\/a>([\s\S]*?)<\/p>/g)].map(m => ({
    n: Number(m[1]),
    text: decode(m[2].replace(/<[^>]*>/g, '')).replace(/^\s*\[P\d+\]\s*/, ''),
  }));
}

// Compare text without spacing, quote marks or width differences, so a quote retyped or copied with other
// quote marks still matches.
const QUOTES = /[\s"'“”‘’「」『』《》〈〉]/g;
export const normalize = text => text.normalize('NFKC').replace(QUOTES, '');

// Short chunks of a quote the author may have shortened with ……, stitched from several sentences or edited a
// little since: each sentence piece is cut into 8-character chunks, so one changed word only loses its chunk.
const CHUNK = 8;
const chunks = quote => quote.split(/(?:…+|\.{3,}|——|[。！？；!?;\n])+/).map(normalize).flatMap(piece => {
  const out = [];
  for (let at = 0; at + 4 <= piece.length; at += CHUNK) out.push(piece.slice(at, at + CHUNK));
  return out;
});

/**
 * The paragraph number the quote comes from, or 0 when it can't be told. An exact match wins; a quote that
 * runs over several paragraphs gives the paragraph it starts in; a shortened or lightly edited quote goes to the
 * paragraph holding most of its chunks (at least half of the quote).
 * @param {{ n: number, text: string }[]} paragraphs @param {string} quote
 */
export function locateQuote(paragraphs, quote) {
  const q = normalize(quote ?? '');
  if (q.length < 4 || !paragraphs.length) return 0;
  const texts = paragraphs.map(p => normalize(p.text));
  const exact = texts.findIndex(t => t.includes(q));
  if (exact >= 0) return paragraphs[exact].n;
  let joined = '';
  const starts = texts.map(t => { const at = joined.length; joined += t; return at; });
  const across = joined.indexOf(q);
  if (across >= 0) return paragraphs[starts.findLastIndex(s => s <= across)].n;
  const parts = chunks(quote);
  let best = 0, bestScore = 0;
  texts.forEach((t, i) => {
    const score = parts.reduce((sum, p) => sum + (t.includes(p) ? p.length : 0), 0);
    if (score > bestScore) { best = paragraphs[i].n; bestScore = score; }
  });
  return bestScore * 2 >= q.length ? best : 0;
}

// Reads each planted chapter once, the first time a quote asks for it, and calls `changed` when one arrives so
// the table draws again with the paragraph links. A chapter not synced yet is skipped: its quotes say 尚未同步.
export class QuoteLocator {
  /** @type {Map<number, { n: number, text: string }[] | null>} null while reading or when unreadable */
  chapters = new Map();
  /** @type {Map<string, number>} */
  found = new Map();
  redraw = false;
  /** @param {{ pathToKey: Map<string, string>, read(path: string): Promise<string | undefined> }} host @param {() => void} changed */
  constructor(host, changed) { this.host = host; this.changed = changed; }

  /** @param {number} chapter @param {string} quote */
  locate = (chapter, quote) => {
    const paragraphs = this.chapters.get(chapter);
    if (paragraphs === undefined) this.read(chapter);
    if (!paragraphs) return 0;
    const key = `${chapter}\n${quote}`;
    let n = this.found.get(key);
    if (n === undefined) this.found.set(key, n = locateQuote(paragraphs, quote));
    return n;
  };

  /** @param {number} chapter */
  read(chapter) {
    const path = `source/C${chapter}.md`;
    if (!this.host.pathToKey.has(path)) return;
    this.chapters.set(chapter, null);
    this.host.read(path).then(html => {
      if (html === undefined) { this.chapters.delete(chapter); return; } // signed out or moved on: ask again next time
      this.chapters.set(chapter, chapterParagraphs(html));
      if (this.redraw) return;
      this.redraw = true;
      queueMicrotask(() => { this.redraw = false; this.changed(); });
    }, () => { /* unreadable chapter: its quotes link to the chapter itself */ });
  }
}
