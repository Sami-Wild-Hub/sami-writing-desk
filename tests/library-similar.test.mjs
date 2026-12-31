// Unit tests for the ranking behind 相似的书 on /library/.
import assert from 'node:assert/strict';
import test from 'node:test';
import { SimilarBooks } from '../src/lib/library/similar.ts';

const make = (title, themes, more = {}) => ({
  slug: title, title, author: `${title} Author`, category: 'Literary', recommend: 4, era: [], novels: [], awards: [], links: {}, cover: '',
  tags: { 年代: [], 地区: [], 题材: themes }, reason: [], blurb: [], more: [], chats: [], ...more,
});
const rated = (...values) => ({ scale: 10, items: ['Prose', 'Readability', 'Moral ambiguity'].map((name, i) => [name, values[i]]) });
const any = () => true;
const titles = (similar) => similar.map(({ book }) => book.title);

test('themes, ratings, notes and a shared chat decide the order and give the reason', async () => {
  const source = make('Source', ['金融与银行', '婚姻与旧情'], { ratings: rated(9, 4, 9), chats: [['Bank Novels', 'c1']], reason: ['银行家的旧账'] });
  const books = [
    source,
    make('Nothing Alike', ['幻想'], { ratings: rated(4, 9, 3) }),
    make('Same Chat', ['金融与银行', '婚姻与旧情'], { ratings: rated(5, 8, 4), chats: [['Bank Novels', 'c1']], reason: ['银行家的旧账'] }),
    make('Same Ratings', ['金融与银行', '婚姻与旧情'], { ratings: rated(9, 4, 9), reason: ['银行家的旧账'] }),
  ];
  const similar = (await SimilarBooks.build(books)).to(source, any);
  assert.deepEqual(new Set(titles(similar)), new Set(['Same Chat', 'Same Ratings']));
  const why = Object.fromEntries(similar.map(({ book, why: text }) => [book.title, text]));
  assert.equal(why['Same Chat'], '都写金融与银行、婚姻与旧情；同一次聊天「Bank Novels」');
  assert.match(why['Same Ratings'], /^都写金融与银行、婚姻与旧情；.*评分接近$/);
});

test('a book named in the notes counts from either side; ordinary words are not titles', async () => {
  const source = make('Source Novel', [], { more: [['怎么读', ['先读 The Leopard，再读这本。A hotel is a hotel; the Hotel burns.']]] });
  const books = [source, make('Hotel', []), make('The Leopard', []), make('Third Book', [], { reason: ['比《Source Novel》更慢。'] })];
  const similar = (await SimilarBooks.build(books)).to(source, any);
  assert.deepEqual(new Set(titles(similar)), new Set(['The Leopard', 'Third Book']));
  assert.match(similar.find(({ book }) => book.title === 'The Leopard').why, /评语里把两本放在一起讲过$/);
});

test('with nothing alike two looser matches remain, and they say so', async () => {
  const books = [make('Source', ['回忆录']), ...[1, 2, 3, 4].map((n) => make(`Other ${n}`, ['幻想']))];
  const similar = (await SimilarBooks.build(books)).to(books[0], any);
  assert.deepEqual(similar.map(({ why }) => why), ['没那么像', '没那么像']);
});

test('at most five books, one per author, and only allowed ones', async () => {
  const reason = ['守城的人和龙'];
  const series = [1, 2, 3].map((n) => make(`Series ${n}`, ['幻想'], { author: 'One Author', reason }));
  const others = [1, 2, 3, 4, 5, 6].map((n) => make(`Other ${n}`, ['幻想'], { reason }));
  const books = [make('Source', ['幻想'], { reason }), ...series, ...others, make('Far Away', ['回忆录'])];
  const similar = (await SimilarBooks.build(books)).to(books[0], (book) => book.title !== 'Other 1');
  assert.equal(similar.length, 5);
  assert.equal(titles(similar).filter((title) => title.startsWith('Series')).length, 1);
  assert.ok(!titles(similar).includes('Other 1'));
  assert.ok(!titles(similar).includes('Source'));
});
