// Unit tests for the default order of the recommendations on /library/.
import assert from 'node:assert/strict';
import test from 'node:test';
import { rankOf } from '../src/lib/library/shelf.ts';

const shelf = { priority: ['Pinned Before'], pairs: {}, stats: { 77: [4, 1_000_000] } };
const make = (title, recommend, readers, awards = [], more = {}) =>
  ({ title, recommend, goodreads: readers ? [4, readers] : null, awards, links: {}, ...more });
const order = (...books) => books.sort((a, b) => rankOf(b, shelf) - rankOf(a, shelf)).map((book) => book.title);

test('recommendation, Goodreads rating count and awards decide the order together', () => {
  assert.deepEqual(order(
    make('Pinned Before', 2.5, 2_000),
    make('Little Read', 5, 2_000),
    make('Everyone Reads It', 2, 3_000_000),
    make('Strong In All', 5, 2_800_000, [['获奖', 'A'], ['提名', 'B']]),
    make('Prize Winner', 5, 2_000, [['获奖', 'A']]),
  ), ['Strong In All', 'Prize Winner', 'Little Read', 'Everyone Reads It', 'Pinned Before']);
});

test('a rating count from the snapshot counts; missing data ranks low instead of failing', () => {
  const link = { links: { Goodreads: 'https://www.goodreads.com/book/show/77' } };
  assert.equal(rankOf(make('Snapshot', 4, 0, [], link), shelf), rankOf(make('In File', 4, 1_000_000), shelf));
  assert.equal(rankOf({ title: 'Bare', recommend: null }, shelf), 0);
});
