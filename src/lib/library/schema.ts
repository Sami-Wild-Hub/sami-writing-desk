// Library book and read-record schemas, HTTPS URL guard, and RTDB payload parser.
import type { ReadRatings } from './scores.ts';

export interface LibraryRatings {
  scale: number;
  estimated?: boolean;
  compare?: string;
  items: [string, number, (number | null)?][];
}

export type LibraryLang = 'en' | 'zh';

export interface LibraryBook {
  /** File name in story-brook/library/books; read records point at it. */
  slug: string;
  title: string;
  author: string;
  gender: '♂' | '♀' | string;
  year: number;
  /** "zh" for Chinese books; absent for English books. */
  language?: 'zh' | null;
  /** Median page count over the English editions; optional. */
  pages?: number | null;
  /** Word count for Chinese books; optional. */
  words?: number | null;
  /** Goodreads average and rating count when the book was added; optional. */
  goodreads?: [number, number] | null;
  /** Douban average (10-point scale) and rating count; optional. */
  douban?: [number, number] | null;
  /** JJWXC average (10-point scale) and collection count; optional. */
  jjwxc?: [number, number] | null;
  category: string;
  novels: string[];
  recommend: number | null;
  /** Empty when no image was found; the page then sets a text cover. */
  cover: string;
  awards: [string, string][];
  era: string[];
  tags: {
    年代: string[];
    地区: string[];
    题材: string[];
    [key: string]: string[];
  };
  reason: string[];
  blurb: string[];
  ratings?: LibraryRatings | null;
  more: [string, string[]][];
  links: Record<string, string>;
  chats: [string, string][];
}

/** One finished book, at households/<householdId>/libraryRead/<id>; an unset field is absent. */
export interface ReadRecord {
  title: string;
  author: string;
  series?: string;
  goodreads?: string;
  cover?: string;
  /** 1 to 5. The page gives half stars; imported ratings may be 3.75 or 4.25. */
  rating?: number;
  /** YYYY-MM-DD */
  date?: string;
  review?: string;
  /** Slug of the recommended book this record finishes. */
  rec?: string;
}

/** A record under this id prefix is a recommendation she deleted, not a book she read; it holds only title, author and rec. */
export const DISCARDED = 'discarded--';

/** A record under this prefix plus a read record's id holds her own sub-scores of that book, as lines in `review`. */
export const SCORES = 'scores--';

/** Title without its series or subtitle. */
export const shortTitle = (title: string) => title.split(/: |：| \[| \(|（/)[0].trim();

const bookKey = ({ title, author }: { title: string; author: string }) =>
  `${shortTitle(title)}|${author.trim().split(/\s+/).at(-1)}`.toLowerCase().replace(/’/g, "'");

/** Imported records carry no `rec`, so they are matched by title and the author's last name. */
export const isSameBook = (record: ReadRecord, book: LibraryBook) =>
  (record.rec ? record.rec === book.slug : bookKey(record) === bookKey(book));

export const bookLang = (book: LibraryBook): LibraryLang => (book.language === 'zh' ? 'zh' : 'en');

/** Matches a read/discarded record to its book card first; otherwise Chinese characters in the title decide. */
export const recordLang = (record: ReadRecord, books: LibraryBook[]): LibraryLang => {
  const matched = books.find((book) => isSameBook(record, book));
  if (matched) return bookLang(matched);
  return /[\u4e00-\u9fff]/.test(record.title) ? 'zh' : 'en';
};

export function safeHttps(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

/** Estimated sub-scores of read books, published next to the cards; absent until the first publish. */
export function parseReadRatings(raw: unknown): ReadRatings {
  const text = (raw as { readRatings?: unknown } | null)?.readRatings;
  return typeof text === 'string' ? JSON.parse(text) as ReadRatings : {};
}

export function parseLibraryPayload(raw: unknown): LibraryBook[] {
  if (!raw || typeof raw !== 'object') return [];
  const record = raw as { books?: unknown };
  const parsed = typeof record.books === 'string' ? JSON.parse(record.books) : record.books;
  if (!Array.isArray(parsed)) throw new Error('书单数据格式不正确');
  const books = parsed.filter((item): item is LibraryBook => Boolean(item && typeof item === 'object'));
  if (books.some((book) => !book.slug)) throw new Error('书单缺少 slug，需要重新发布');
  return books;
}
