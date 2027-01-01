// Unit tests for the default order of the recommendations on /library/.
import assert from 'node:assert/strict';
import test from 'node:test';
import { recordLang } from '../src/lib/library/schema.ts';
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

test('Chinese books use Douban rating count on the same scale and weights', () => {
  const zh = { title: '繁花', language: 'zh', recommend: 4, douban: [8.7, 30_000], awards: [], links: {} };
  const en = make('Same Reach', 4, 30_000);
  const zhLow = { title: '小众书', language: 'zh', recommend: 4, douban: [9.1, 300], awards: [], links: {} };
  assert.equal(rankOf(zh, shelf), rankOf(en, shelf));
  assert.ok(rankOf(zh, shelf) > rankOf(zhLow, shelf));
});

test('JJWXC-only books count collections divided by ten; Douban takes precedence when both exist', () => {
  const jjwxcOnly = { title: '晋江书', language: 'zh', recommend: 4, jjwxc: [9.6, 300_000], awards: [], links: {} };
  const doubanSame = { title: '豆瓣书', language: 'zh', recommend: 4, douban: [8.7, 30_000], awards: [], links: {} };
  const both = { title: '双评分', language: 'zh', recommend: 4, douban: [8.7, 3_000], jjwxc: [9.6, 300_000], awards: [], links: {} };
  const doubanSmall = { title: '小豆瓣', language: 'zh', recommend: 4, douban: [8.7, 3_000], awards: [], links: {} };
  assert.equal(rankOf(jjwxcOnly, shelf), rankOf(doubanSame, shelf));
  assert.equal(rankOf(both, shelf), rankOf(doubanSmall, shelf));
});

test('recordLang follows the matched card language first, then falls back to Chinese characters in title', () => {
  const books = [
    { slug: 'zh-ascii', title: 'ASCII Title', author: 'A', language: 'zh' },
    { slug: 'en-book', title: 'English Book', author: 'B' },
  ];
  assert.equal(recordLang({ title: 'ASCII Title', author: 'A', rec: 'zh-ascii' }, books), 'zh');
  assert.equal(recordLang({ title: 'English Book', author: 'B', rec: 'en-book' }, books), 'en');
  assert.equal(recordLang({ title: '知否知否', author: '关心则乱' }, books), 'zh');
  assert.equal(recordLang({ title: 'Lantern Season', author: 'Ida Marsh' }, books), 'en');
});
