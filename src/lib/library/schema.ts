// Library book schema, HTTPS URL guard, and RTDB payload parser.

export interface LibraryRatings {
  scale: number;
  estimated?: boolean;
  compare?: string;
  items: [string, number, (number | null)?][];
}

export interface LibraryBook {
  title: string;
  author: string;
  gender: '♂' | '♀' | string;
  year: number;
  /** Median page count over the English editions; optional. */
  pages?: number | null;
  /** Goodreads average and rating count when the book was added; optional. */
  goodreads?: [number, number] | null;
  category: string;
  novels: string[];
  recommend: number | null;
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
  mine?: {
    read: boolean;
    rating: number | null;
    review: string;
  };
}

export function safeHttps(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

export function parseLibraryPayload(raw: unknown): LibraryBook[] {
  if (!raw || typeof raw !== 'object') return [];
  const record = raw as { books?: unknown };
  const parsed = typeof record.books === 'string' ? JSON.parse(record.books) : record.books;
  if (!Array.isArray(parsed)) throw new Error('书单数据格式不正确');
  return parsed.filter((item): item is LibraryBook => Boolean(item && typeof item === 'object'));
}
