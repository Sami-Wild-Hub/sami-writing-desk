// Sub-scores of the read books: what the library already says about a book, and her own changes on top.
import { shortTitle, type LibraryBook, type LibraryRatings, type ReadRecord } from './schema.ts';

export const DIMENSIONS = [
  'Prose', 'Psychological complexity', 'Political sophistication', 'Plot architecture',
  'Romantic tension', 'Moral ambiguity', 'Readability', 'Emotional devastation',
];
export const FULL_SCORE = 10;

/** Points out of ten by dimension. */
export type Scores = Record<string, number>;
/** Estimates for read books that no card scores, by record id. */
export type ReadRatings = Record<string, { by: string; items: [string, number][] }>;

export interface ScoreSheet {
  /** Who gave `base`. */
  by: string;
  base: Scores;
  mine: Scores;
  compare?: { title: string; scores: Scores };
}

const titleKey = (title: string) => shortTitle(title).toLowerCase().replace(/’/g, "'");

/** One "Prose 8.5" per line: the database rules leave a record no field but its review for this. */
export const formatScores = (scores: Scores) => Object.entries(scores).map(([name, score]) => `${name} ${score}`).join('\n');

export const parseScores = (text: string | undefined): Scores => Object.fromEntries((text ?? '').split('\n')
  .map((line) => line.match(/^(.+) (\d+(?:\.\d+)?)$/))
  .filter((match) => match !== null && Number(match[2]) <= FULL_SCORE)
  .map((match) => [match![1], Number(match![2])]));

const mostCommon = (values: number[]) => {
  const count = (value: number) => values.filter((other) => other === value).length;
  return values.reduce((best, value) => (count(value) > count(best) ? value : best));
};

/** Scores a book was given as the read half of other books' comparisons, by title key. */
function comparedScores(books: LibraryBook[]): Map<string, Scores> {
  const given = new Map<string, Map<string, number[]>>();
  for (const { ratings } of books) {
    if (!ratings?.compare) continue;
    const key = titleKey(ratings.compare);
    const byName = given.get(key) ?? given.set(key, new Map()).get(key)!;
    for (const [name, , score] of ratings.items) if (score != null) byName.set(name, [...(byName.get(name) ?? []), score]);
  }
  return new Map([...given].map(([key, byName]) => [key, Object.fromEntries([...byName].map(([name, scores]) => [name, mostCommon(scores)]))]));
}

export class ScoreBook {
  private readonly compared: Map<string, Scores>;

  /** `mineOf` reads her own scores of a record. */
  constructor(books: LibraryBook[], private readonly estimates: ReadRatings, private readonly mineOf: (id: string) => Scores) {
    this.compared = comparedScores(books);
  }

  sheet(id: string, record: ReadRecord, book: LibraryBook | undefined, records: Map<string, ReadRecord>): ScoreSheet {
    const ratings = book?.ratings;
    const base = { ...this.compared.get(titleKey(record.title)), ...Object.fromEntries((ratings?.items ?? []).map(([name, score]) => [name, score])) };
    const estimate = Object.keys(base).length ? undefined : this.estimates[id];
    const refs = (ratings?.items ?? []).filter((item) => item[2] != null).map(([name, , score]): [string, number] => [name, score!]);
    return {
      by: estimate?.by ?? 'GPT',
      base: estimate ? Object.fromEntries(estimate.items) : base,
      mine: this.mineOf(id),
      ...(ratings?.compare && refs.length
        ? { compare: { title: ratings.compare, scores: { ...Object.fromEntries(refs), ...this.mineByTitle(ratings.compare, records) } } }
        : {}),
    };
  }

  /** A recommendation's ratings with the comparison column showing her own scores of that read book. */
  adjusted(ratings: LibraryRatings | null | undefined, records: Map<string, ReadRecord>): LibraryRatings | null | undefined {
    const mine = ratings?.compare ? this.mineByTitle(ratings.compare, records) : {};
    if (!ratings || !Object.keys(mine).length) return ratings;
    return { ...ratings, items: ratings.items.map(([name, score, ref]) => [name, score, mine[name] ?? ref]) };
  }

  private mineByTitle(title: string, records: Map<string, ReadRecord>): Scores {
    const found = [...records].find(([, record]) => titleKey(record.title) === titleKey(title));
    return found ? this.mineOf(found[0]) : {};
  }
}
