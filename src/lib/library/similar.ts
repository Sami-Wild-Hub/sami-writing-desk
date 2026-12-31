// 相似的书: ranks books against one another by what GPT wrote about them (themes, ratings, reasons, source chats).
import { regionsOf } from './render.ts';
import type { LibraryBook } from './schema.ts';

export interface Similar { book: LibraryBook; why: string }

interface Profile {
  book: LibraryBook;
  /** GPT's own words, for finding the titles it names. */
  notes: string;
  themes: string[];
  regions: string[];
  /** Rating per dimension, in standard deviations from the library's mean. */
  ratings: Map<string, number>;
  words: Map<string, number>;
}

const WEIGHT = { named: 2.2, themes: 3, text: 2.5, ratings: 2, chat: 1.5, regions: 1, era: 0.7, category: 0.5, recommend: 0.5 };
/** Score from which two books read as alike; it was set by looking at the pairs around it in the real library. */
const ALIKE = 5.5;
const MOST = 5;
/** Shown even when fewer books are alike, with a note that they are a looser match. */
const LEAST = 2;
/** Two rating profiles whose average gap is below this many standard deviations count as close. */
const CLOSE = 0.6;
const DIMENSIONS: Record<string, string> = {
  Prose: '文笔',
  'Psychological complexity': '心理深度',
  'Political sophistication': '政治博弈',
  'Plot architecture': '情节结构',
  'Romantic tension': '感情张力',
  'Moral ambiguity': '道德灰度',
  Readability: '易读程度',
  'Emotional devastation': '虐心程度',
};

/** Books prepared before the page gets a turn; reading all of them in one go freezes a phone for a second. */
const SLICE = 12;
const pause = () => new Promise<void>((resolve) => { setTimeout(resolve); });

const shared = (a: string[], b: string[]) => a.filter((x) => b.includes(x));
const plain = (text: string) => text.replace(/[’‘]/g, "'");

/** How often each English word and each pair of neighbouring Chinese characters occurs. */
function wordsOf(text: string): Map<string, number> {
  const words = new Map<string, number>();
  const add = (word: string) => words.set(word, (words.get(word) ?? 0) + 1);
  text.toLowerCase().match(/[a-z]{3,}/g)?.forEach(add);
  for (const run of text.match(/[\u4e00-\u9fff]{2,}/g) ?? []) for (let i = 1; i < run.length; i++) add(run.slice(i - 1, i + 1));
  return words;
}

/** A one-word title such as Hotel or Possession is also an ordinary word, so it only counts inside 《》. */
function names(notes: string, title: string): boolean {
  const name = plain(title);
  if (!name.includes(' ')) return notes.includes(`《${name}》`);
  const at = notes.indexOf(name);
  return at >= 0 && !/[a-z]/i.test(notes[at - 1] ?? '') && !/^(?:[a-z]| [A-Z])/.test(notes.slice(at + name.length));
}

export class SimilarBooks {
  private readonly profiles: Profile[];
  /** 1 for something only one book has, 0 for something every book has. */
  private readonly rarity: (kind: string, value: string) => number;

  private constructor(profiles: Profile[], rarity: (kind: string, value: string) => number) {
    this.profiles = profiles;
    this.rarity = rarity;
  }

  static async build(books: LibraryBook[]): Promise<SimilarBooks> {
    const counts = new Map<string, number>();
    const count = (kind: string, values: Iterable<string>) => {
      for (const value of values) counts.set(`${kind}:${value}`, (counts.get(`${kind}:${value}`) ?? 0) + 1);
    };
    const top = Math.log(books.length + 1);
    const rarity = (kind: string, value: string) => Math.log((books.length + 1) / (counts.get(`${kind}:${value}`) ?? 1)) / top;

    const values = new Map<string, number[]>();
    for (const [name, value] of books.flatMap((book) => book.ratings?.items ?? [])) values.set(name, [...(values.get(name) ?? []), value]);
    const spread = new Map([...values].map(([name, list]) => {
      const mean = list.reduce((sum, value) => sum + value, 0) / list.length;
      return [name, { mean, deviation: Math.sqrt(list.reduce((sum, value) => sum + (value - mean) ** 2, 0) / list.length) || 1 }];
    }));

    const texts: Map<string, number>[] = [];
    const uses = new Map<string, number>();
    for (const [i, book] of books.entries()) {
      if (i % SLICE === 0) await pause();
      texts.push(wordsOf([...(book.reason ?? []), ...(book.blurb ?? []), ...(book.more ?? []).flatMap(([, body]) => body)].join('\n')));
      count('theme', book.tags?.题材 ?? []);
      count('region', regionsOf(book));
      count('chat', (book.chats ?? []).map(([, id]) => id));
      for (const word of texts[i].keys()) uses.set(word, (uses.get(word) ?? 0) + 1);
    }

    const profiles: Profile[] = [];
    for (const [i, book] of books.entries()) {
      if (i % SLICE === 0) await pause();
      const words = new Map<string, number>();
      let squares = 0;
      for (const [word, times] of texts[i]) {
        // A word that no other book uses cannot bring two books together.
        const used = uses.get(word)!;
        if (used === 1) continue;
        const value = (1 + Math.log(times)) * Math.log((books.length + 1) / used);
        words.set(word, value);
        squares += value * value;
      }
      const length = Math.sqrt(squares) || 1;
      for (const [word, value] of words) words.set(word, value / length);
      profiles.push({
        book,
        notes: plain([...(book.reason ?? []), ...(book.more ?? []).flatMap(([heading, body]) => [heading, ...body])].join('\n')),
        themes: book.tags?.题材 ?? [],
        regions: regionsOf(book),
        ratings: new Map((book.ratings?.items ?? []).map(([name, value]) => [name, (value - spread.get(name)!.mean) / spread.get(name)!.deviation])),
        words,
      });
    }
    return new SimilarBooks(profiles, rarity);
  }

  /** The closest books that pass `allowed`, at most one per author. */
  to(book: LibraryBook, allowed: (book: LibraryBook) => boolean): Similar[] {
    const self = this.profiles.find((profile) => profile.book === book)!;
    const others = this.profiles.filter((profile) => profile !== self && allowed(profile.book));
    const texts = others.map((other) => this.text(self, other));
    const most = Math.max(...texts) || 1;
    const ranked = others.map((other, i) => ({ other, score: this.score(self, other, texts[i] / most) })).sort((a, b) => b.score - a.score);
    const authors = new Set<string>();
    return ranked
      .filter(({ other }) => !authors.has(other.book.author) && authors.add(other.book.author))
      .filter(({ score }, i) => i < LEAST || (i < MOST && score >= ALIKE))
      .map(({ other, score }) => ({ book: other.book, why: [score < ALIKE ? '没那么像' : '', this.why(self, other)].filter(Boolean).join('：') }));
  }

  private score(a: Profile, b: Profile, text: number): number {
    const gap = this.gap(a, b);
    return WEIGHT.named * Number(this.named(a, b)) +
      WEIGHT.themes * this.overlap('theme', a.themes, b.themes) +
      WEIGHT.text * text +
      WEIGHT.ratings * (gap === null ? 0 : Math.exp(-gap)) +
      WEIGHT.chat * (this.chat(a, b)?.rarity ?? 0) +
      WEIGHT.regions * this.overlap('region', a.regions, b.regions) +
      WEIGHT.era * Number(shared(a.book.era ?? [], b.book.era ?? []).length > 0) +
      WEIGHT.category * Number(a.book.category === b.book.category) +
      WEIGHT.recommend * ((b.book.recommend ?? 0) / 5);
  }

  /** Whether GPT names one of the two while writing about the other. */
  private named(a: Profile, b: Profile) { return names(a.notes, b.book.title) || names(b.notes, a.book.title); }

  /** Shared part of two tag lists, counting rare tags for more. */
  private overlap(kind: string, a: string[], b: string[]): number {
    const sum = (values: string[]) => values.reduce((total, value) => total + this.rarity(kind, value), 0);
    return sum(shared(a, b)) / (sum([...new Set([...a, ...b])]) || 1);
  }

  private text(a: Profile, b: Profile): number {
    let sum = 0;
    for (const [word, value] of a.words) sum += value * (b.words.get(word) ?? 0);
    return sum;
  }

  /** Average distance between two rating profiles, or null when fewer than three dimensions are shared. */
  private gap(a: Profile, b: Profile): number | null {
    const names = [...a.ratings.keys()].filter((name) => b.ratings.has(name));
    if (names.length < 3) return null;
    return names.reduce((sum, name) => sum + Math.abs(a.ratings.get(name)! - b.ratings.get(name)!), 0) / names.length;
  }

  /** The most specific chat both books came from. */
  private chat(a: Profile, b: Profile): { title: string; rarity: number } | undefined {
    return (a.book.chats ?? []).filter(([, id]) => b.book.chats?.some(([, other]) => other === id))
      .map(([title, id]) => ({ title, rarity: this.rarity('chat', id) }))
      .sort((x, y) => y.rarity - x.rarity)[0];
  }

  private why(a: Profile, b: Profile): string {
    const parts: string[] = [];
    if (this.named(a, b)) parts.push('评语里把两本放在一起讲过');
    const themes = shared(a.themes, b.themes).sort((x, y) => this.rarity('theme', y) - this.rarity('theme', x));
    if (themes.length) parts.push(`都写${themes.slice(0, 2).join('、')}`);
    const chat = this.chat(a, b);
    if (chat) parts.push(`同一次聊天「${chat.title}」`);
    const gap = this.gap(a, b);
    if (gap !== null && gap < CLOSE) {
      // The dimensions that set both books apart from the rest of the library say the most.
      const alike = [...a.ratings.keys()].filter((name) => b.ratings.has(name))
        .map((name) => ({ name, x: a.ratings.get(name)!, y: b.ratings.get(name)! }))
        .filter(({ x, y }) => Math.abs(x - y) < CLOSE)
        .sort((p, q) => Math.abs(q.x + q.y) - Math.abs(p.x + p.y));
      if (alike.length) parts.push(`${alike.slice(0, 2).map(({ name }) => DIMENSIONS[name] ?? name).join('、')}评分接近`);
    }
    return parts.slice(0, 2).join('；');
  }
}
