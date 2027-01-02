// The page behind the gate: 推书 and 已读 lists with search and filters, the opened block, and the save status.
// Reads and writes: localStorage library-novel.
import { esc } from '../archive/ui.ts';
import { createEditor, type Editor } from './editor.ts';
import { renderCard, renderDiscard, renderDiscarded, renderDone, renderFilters, renderPanelInner, renderSimilar, shelfLine, textCover, type FilterGroup } from './render.ts';
import type { ReadStore } from './readStore.ts';
import { readFilters, renderWall, scoreHtml, type ReadEntry, type ReadSort } from './readWall.ts';
import { DISCARDED, SCORES, isSameBook, recordLang, safeHttps, type LibraryBook, type LibraryLang, type ReadRecord } from './schema.ts';
import { ScoreBook, type ReadRatings } from './scores.ts';
import { goodreadsId, pagesOf, rankOf, shelfFilters, statsOf, type Shelf } from './shelf.ts';
import { SimilarBooks } from './similar.ts';

const NOVEL_KEY = 'library-novel';
const ALL_NOVELS = '全部小说';
/** A group in `novels` that is not a novel: it goes after the novels and gets no 《》. */
const EVERYDAY = 'everyday research';

export interface LibraryViewOptions {
  lang: LibraryLang;
  allBooks: LibraryBook[];
  langLinks: Record<LibraryLang, string>;
}

const shellHtml = (lang: LibraryLang, links: Record<LibraryLang, string>) =>
  `<div class="lib-page"><header class="lib-bar"><h1>阿毛书屋</h1>` +
  `<nav class="lib-lang" aria-label="中英文书屋">` +
  `<a href="${esc(links.en)}"${lang === 'en' ? ' aria-current="page"' : ''}>英文</a>` +
  `<a href="${esc(links.zh)}"${lang === 'zh' ? ' aria-current="page"' : ''}>中文</a>` +
  `</nav>` +
  `<nav class="lib-tabs" aria-label="推书和已读"><a href="#">推书<b></b></a><a href="#read">已读<b></b></a></nav>` +
  `<select id="novel" aria-label="为哪本小说找书"></select>` +
  `<select id="lib-sort" aria-label="已读怎么排"><option value="time">最近读完的在前</option><option value="score">分数高的在前</option></select>` +
  `<input type="search" id="lib-search" placeholder="书名、作者" aria-label="搜索书名、作者"></header>` +
  `<button type="button" class="lib-ftab" aria-controls="f" aria-expanded="false">筛选<b></b></button>` +
  `<aside class="lib-filters" id="f"></aside><section class="lib-list"></section></div>` +
  `<div class="lib-unsaved" role="alert" hidden><span></span><button type="button">重试</button></div>` +
  `<div class="lib-undo" role="status" hidden><span></span><button type="button">撤销</button></div>`;

/** `card` is the recommendation or tile the block belongs to: a book index, or a record id on the read page. */
interface Opened { kind: 'info' | 'mine'; card: string; panel: HTMLElement; recordId?: string; editor?: Editor }

/** How long the undo bar stays. */
const UNDO_TIME = 10_000;

const plain = (text: string) => text.toLowerCase().replace(/’/g, "'");
const isPhone = () => window.matchMedia('(max-width: 760px)').matches;

const today = () => {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, '0')).join('-');
};

export class LibraryView {
  private readonly el: <T extends HTMLElement>(selector: string) => T;
  private readonly page: HTMLElement;
  private readonly novel: HTMLSelectElement;
  private readonly sort: HTMLSelectElement;
  private readonly search: HTMLInputElement;
  private readonly filters: HTMLElement;
  private readonly list: HTMLElement;
  private readonly groups: FilterGroup<LibraryBook>[];
  private readonly listeners = new AbortController();
  private opened: Opened | null = null;
  private readonly similar: Promise<SimilarBooks>;
  private readonly scores: ScoreBook;
  private readonly lang: LibraryLang;
  private readonly allBooks: LibraryBook[];
  private listWidth = 0;
  private undoTimer = 0;

  constructor(
    root: HTMLElement,
    private readonly books: LibraryBook[],
    private readonly shelf: Shelf,
    private readonly store: ReadStore,
    estimates: ReadRatings,
    options: LibraryViewOptions,
  ) {
    this.lang = options.lang;
    this.allBooks = options.allBooks;
    root.innerHTML = shellHtml(options.lang, options.langLinks);
    this.el = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
    this.page = this.el('.lib-page');
    this.novel = this.el('#novel');
    this.sort = this.el('#lib-sort');
    this.search = this.el('#lib-search');
    this.filters = this.el('#f');
    this.list = this.el('.lib-list');
    this.groups = shelfFilters(books, shelf);
    this.fillNovels();
    this.listen();
    store.onState = (id, state) => {
      if (this.opened?.recordId && [this.opened.recordId, SCORES + this.opened.recordId].includes(id)) this.opened.editor?.showState(state);
      this.showUnsaved();
    };
    this.showUnsaved();
    this.showPage();
    this.similar = SimilarBooks.build(books);
    this.scores = new ScoreBook(books, estimates, store.scoresOf);
  }

  dispose() {
    this.listeners.abort();
    clearTimeout(this.undoTimer);
  }

  private get onReadPage() { return location.hash === '#read'; }

  private readonly belongsHere = (record: ReadRecord) => recordLang(record, this.allBooks) === this.lang;

  private pageRecords(): ReadEntry[] {
    return [...this.store.records].filter(([, record]) => this.belongsHere(record));
  }

  private pageRecordsMap(): Map<string, ReadRecord> {
    return new Map(this.pageRecords());
  }

  private pageDiscarded(): ReadEntry[] {
    return [...this.store.discarded].filter(([, record]) => this.belongsHere(record));
  }

  private recordOf(book: LibraryBook): ReadEntry | undefined {
    return [...this.store.records].find(([, record]) => isSameBook(record, book));
  }

  /** Still worth recommending: neither read nor deleted. */
  private readonly isOffered = (book: LibraryBook) =>
    !this.recordOf(book) && ![...this.store.discarded.values()].some((record) => isSameBook(record, book));

  private get offered() { return this.books.filter(this.isOffered); }

  private readonly inNovel = (book: LibraryBook) =>
    this.novel.value === ALL_NOVELS || (book.novels ?? []).includes(this.novel.value);

  private fillNovels() {
    const used = [...new Set(this.books.flatMap((book) => book.novels ?? []))];
    const novels = used.filter((name) => name !== EVERYDAY);
    const names = [...novels, ...(used.includes(EVERYDAY) ? [EVERYDAY] : []), ALL_NOVELS];
    this.novel.innerHTML = names
      .map((name) => `<option value="${esc(name)}">${novels.includes(name) ? `《${esc(name)}》` : esc(name)}</option>`).join('');
    let saved: string | null = null;
    try { saved = localStorage.getItem(NOVEL_KEY); } catch { /* ignore storage restrictions */ }
    this.novel.value = saved && names.includes(saved) ? saved : names[0];
  }

  private listen() {
    const { signal } = this.listeners;
    this.page.addEventListener('input', (event) => {
      if (event.target === this.novel) {
        try { localStorage.setItem(NOVEL_KEY, this.novel.value); } catch { /* ignore */ }
        this.drawFilters();
      }
      this.draw();
    });
    // Phone only: the left-edge tab slides the filters in; tapping the backdrop (the page itself) closes them.
    this.page.addEventListener('click', (event) => {
      const tab = this.el('.lib-ftab');
      const onTab = tab.contains(event.target as Node);
      if (!onTab && event.target !== this.page) return;
      const open = onTab && !this.page.classList.contains('filters-open');
      this.page.classList.toggle('filters-open', open);
      tab.setAttribute('aria-expanded', String(open));
    });
    this.list.addEventListener('click', (event) => this.onListClick(event.target as Element));
    // Covers wider than a common book keep their own ratio, so no lettering is cut off.
    this.list.addEventListener('load', ({ target }) => {
      if (!(target instanceof HTMLImageElement) || !target.matches('.rcov')) return;
      const ratio = target.naturalWidth / target.naturalHeight;
      if (ratio > 0.68) target.style.aspectRatio = String(ratio);
    }, true);
    this.list.addEventListener('error', ({ target }) => {
      if (!(target instanceof HTMLImageElement)) return;
      const read = target.closest<HTMLElement>('.rd');
      const item = read ? this.store.records.get(read.dataset.id!) : this.books[Number(target.closest<HTMLElement>('[data-i]')?.dataset.i)];
      if (item) target.outerHTML = textCover(read ? 'rcov' : target.matches('.cov') ? 'cov' : 'scov', item);
    }, true);
    const retry = this.el<HTMLButtonElement>('.lib-unsaved button');
    retry.addEventListener('click', () => {
      retry.disabled = true;
      retry.textContent = '正在重试…';
      this.store.retry();
    });
    this.el('.lib-undo button').addEventListener('click', () => this.restore(this.el('.lib-undo').dataset.id!));
    window.addEventListener('hashchange', () => this.showPage(), { signal });
    window.addEventListener('resize', () => this.replace(), { signal });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !event.isComposing && this.opened) this.close(true);
    }, { signal });
  }

  private onListClick(target: Element) {
    if (target.closest('.fin, .shut')) return this.close(true);
    if (target.closest('.back')) return this.putBack();
    if (target.closest('.discard')) return this.discard();
    const restore = target.closest<HTMLElement>('.restore');
    if (restore) return this.restore(restore.dataset.id!);
    if (target.closest('.op')) return this.toggle('mine', target.closest<HTMLElement>('.rd')!.dataset.id!);
    if (target.closest('.done')) {
      const { card } = this.opened!;
      const book = this.books[Number(card)];
      if (!this.recordOf(book)) this.finish(book, this.cardOf(card)!);
      return this.toggle('mine', card);
    }
    const sim = target.closest<HTMLElement>('.sim');
    if (sim) return this.visit(sim.dataset.i!);
    const card = target.closest<HTMLElement>('.lib-card');
    if (card && (target.closest('.tog') || (isPhone() && !target.closest('a, button')))) {
      this.toggle('info', card.dataset.i!);
    }
  }

  /** Opens a similar book right after the one it was found from, even when the filters hide it; the next draw restores the order. */
  private visit(key: string) {
    const from = this.cardOf(this.opened!.card)!;
    this.close(false);
    const card = this.cardOf(key);
    if (card) from.after(card);
    else from.insertAdjacentHTML('afterend', this.cardHtml(this.books[Number(key)]));
    this.toggle('info', key);
    const shown = this.cardOf(key)!;
    shown.scrollIntoView({ block: 'start', behavior: 'smooth' });
    shown.querySelector<HTMLElement>('.tog')!.focus({ preventScroll: true });
  }

  private finish(book: LibraryBook, card: HTMLElement) {
    const { slug, title, author } = book;
    const cover = safeHttps(book.cover);
    const goodreads = goodreadsId(book);
    this.store.create(slug, { title, author, date: today(), rec: slug, ...(cover ? { cover } : {}), ...(goodreads ? { goodreads } : {}) });
    this.dress(card);
    this.count();
  }

  private putBack() {
    const { recordId, card } = this.opened!;
    const record = this.store.records.get(recordId!);
    const scored = Object.keys(this.store.scoresOf(recordId!)).length > 0;
    // A record that did not come from a recommendation leaves nothing behind to mark again, so it always asks.
    const question = record?.rec
      ? '放回推书会删掉这本书的评分和评价，确定吗？'
      : `从已读删掉《${record?.title}》？评分和评价会一起删掉，不能恢复。`;
    if ((!record?.rec || record.review || record.rating || scored) && !confirm(question)) return;
    this.store.remove(recordId!);
    this.close(true);
    if (this.onReadPage) return;
    this.dress(this.cardOf(card)!);
    this.drawFilters(true);
    this.count();
  }

  /** Deletes the opened recommendation; the next card takes its place. */
  private discard() {
    const { card } = this.opened!;
    const { slug, title, author } = this.books[Number(card)];
    this.drop();
    const host = this.cardOf(card)!;
    const neighbour = [host.nextElementSibling, host.previousElementSibling].find((item) => item?.matches('.lib-card')) as HTMLElement | undefined;
    const id = DISCARDED + slug;
    this.store.create(id, { title, author, rec: slug });
    this.drawFilters(true);
    this.draw();
    this.focusCard(neighbour?.dataset.i);
    const undo = this.el('.lib-undo');
    undo.dataset.id = id;
    undo.querySelector('span')!.textContent = `已删掉《${title}》，不再推荐`;
    undo.hidden = false;
    clearTimeout(this.undoTimer);
    this.undoTimer = window.setTimeout(() => { undo.hidden = true; }, UNDO_TIME);
  }

  private restore(id: string) {
    const record = this.store.discarded.get(id);
    this.el('.lib-undo').hidden = true;
    if (!record) return;
    this.store.remove(id);
    this.drawFilters(true);
    this.draw();
    this.focusCard(String(this.books.findIndex((book) => isSameBook(record, book))));
  }

  private focusCard(key: string | undefined) {
    const host = key === undefined ? null : this.cardOf(key);
    host?.scrollIntoView({ block: 'nearest' });
    host?.querySelector<HTMLElement>('.op, .tog')?.focus({ preventScroll: true });
  }

  /** A finished recommendation turns ink and shows her own stars; it moves to 已读 when the page is next drawn. */
  private dress(card: HTMLElement) {
    const book = this.books[Number(card.dataset.i)];
    const record = this.recordOf(book)?.[1];
    card.classList.toggle('finished', Boolean(record));
    card.querySelector('.cat')!.innerHTML = record
      ? `<span>已读完</span><span class="sc">${scoreHtml(record.rating)}</span>`
      : shelfLine(book);
  }

  private showPage() {
    const [here, other] = this.onReadPage ? ['#read', '#'] : ['#', '#read'];
    this.el(`.lib-tabs a[href="${here}"]`).setAttribute('aria-current', 'page');
    this.el(`.lib-tabs a[href="${other}"]`).removeAttribute('aria-current');
    this.novel.hidden = this.onReadPage;
    this.sort.hidden = !this.onReadPage;
    this.search.value = '';
    this.el('.lib-undo').hidden = true;
    this.drop();
    this.drawFilters();
    this.draw();
    window.scrollTo(0, 0);
  }

  private drawFilters(keep = false) {
    const keyOf = (input: HTMLInputElement) => `${input.dataset.k}:${input.value}`;
    const checked = keep ? [...this.filters.querySelectorAll<HTMLInputElement>(':checked')].map(keyOf) : [];
    if (this.onReadPage) {
      const records = this.pageRecords().map(([, record]) => record);
      this.filters.innerHTML = renderFilters(records, readFilters(records));
    } else {
      const books = this.offered.filter(this.inNovel);
      const pairs = this.novel.value === ALL_NOVELS ||
        books.some((book) => this.shelf.priority.includes(book.title) || book.tags?.人物关系?.length);
      this.filters.innerHTML = renderFilters(books, this.groups.filter((group) => pairs || group.key !== '人物关系'));
    }
    this.filters.querySelectorAll('input').forEach((input) => { input.checked = checked.includes(keyOf(input)); });
  }

  private matcher<T extends LibraryBook | ReadRecord>(groups: FilterGroup<T>[]): (item: T) => boolean {
    const active: Record<string, string[]> = {};
    this.filters.querySelectorAll<HTMLInputElement>(':checked').forEach((input) => (active[input.dataset.k!] ??= []).push(input.value));
    this.el('.lib-ftab b').textContent = String(Object.values(active).flat().length || '');
    const query = plain(this.search.value.trim());
    return (item) => plain(`${item.title}${item.author}`).includes(query) &&
      groups.every(({ key, get }) => !active[key] || active[key].some((value) => get(item).includes(value)));
  }

  private draw() {
    this.drop();
    this.list.className = `lib-list ${this.onReadPage ? 'rd-grid' : 'lib-grid'}`;
    this.list.setAttribute('aria-label', this.onReadPage ? '已读列表' : '推书列表');
    const html = this.onReadPage ? this.wallHtml() : this.cardsHtml();
    const empty = this.onReadPage
      ? (this.pageRecords().length ? '没有符合的书' : '还没有已读记录')
      : (this.offered.length ? '没有符合的书' : '还没有推书');
    this.list.innerHTML = html || `<p class="lib-empty">${empty}</p>`;
    if (!this.onReadPage) {
      this.list.insertAdjacentHTML('beforeend',
        renderDiscarded(this.pageDiscarded().map(([id, { title, author }]) => [id, title, author])));
    }
    this.count();
  }

  private wallHtml(): string {
    const entries = this.pageRecords();
    const matches = this.matcher(readFilters(entries.map(([, record]) => record)));
    return renderWall(entries.filter(([, record]) => matches(record)), this.sort.value as ReadSort);
  }

  private cardsHtml(): string {
    const matches = this.matcher(this.groups);
    return this.offered.filter((book) => this.inNovel(book) && matches(book))
      .sort((a, b) => rankOf(b, this.shelf) - rankOf(a, this.shelf))
      .map((book) => this.cardHtml(book)).join('');
  }

  private cardHtml(book: LibraryBook): string {
    return renderCard(book, this.books.indexOf(book), statsOf(book, this.shelf), pagesOf(book, this.shelf));
  }

  private count() {
    this.el('.lib-tabs a[href="#"] b').textContent = String(this.offered.length);
    this.el('.lib-tabs a[href="#read"] b').textContent = String(this.pageRecords().length);
  }

  private showUnsaved() {
    const titles = this.store.unsaved();
    const bar = this.el('.lib-unsaved');
    bar.hidden = !titles.length;
    if (!titles.length) return;
    bar.querySelector('span')!.textContent = `没存上：${titles.join('、')}。改动还留在这台设备上。`;
    const retry = bar.querySelector('button')!;
    retry.disabled = false;
    retry.textContent = '重试';
  }

  private cardOf(key: string): HTMLElement | null {
    return this.onReadPage
      ? this.list.querySelector<HTMLElement>(`.rd[data-id="${CSS.escape(key)}"]`)?.parentElement ?? null
      : this.list.querySelector<HTMLElement>(`.lib-card[data-i="${key}"]`);
  }

  private toggle(kind: Opened['kind'], card: string) {
    const same = this.opened?.kind === kind && this.opened.card === card;
    const anchor = !same && kind === 'info' && isPhone() ? this.cardOf(card)?.getBoundingClientRect().top ?? null : null;
    if (this.opened) this.close(same);
    if (same) return;
    const host = this.cardOf(card);
    if (!host) return;
    this.opened = kind === 'info' ? this.infoPanel(card) : this.editorPanel(card);
    const button = host.querySelector(kind === 'info' ? '.tog' : '.op');
    button?.setAttribute('aria-expanded', 'true');
    if (kind === 'info') button!.textContent = '收起';
    this.place(host);
    if (anchor !== null) window.scrollBy(0, host.getBoundingClientRect().top - anchor);
    else this.opened.panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  private infoPanel(card: string): Opened {
    const book = this.books[Number(card)];
    const panel = document.createElement('section');
    panel.className = 'panel';
    panel.dataset.cat = book.category;
    panel.setAttribute('aria-label', book.title);
    const finished = Boolean(this.recordOf(book));
    panel.innerHTML = `${renderPanelInner(book, this.scores.adjusted(book.ratings, this.pageRecordsMap()))}<div class="acts">${renderDone(finished)}${finished ? '' : renderDiscard()}</div><button type="button" class="shut">收起</button>`;
    void this.similar.then((all) => panel.querySelector('.shut')!.insertAdjacentHTML('beforebegin',
      renderSimilar(all.to(book, this.isOffered), (other) => this.books.indexOf(other))));
    return { kind: 'info', card, panel };
  }

  private editorPanel(card: string): Opened {
    const [recordId, record] = this.onReadPage
      ? [card, this.store.records.get(card)!]
      : this.recordOf(this.books[Number(card)])!;
    const book = this.books.find((item) => isSameBook(record, item));
    const editor = createEditor({
      record,
      // On the recommendation page the card itself is right above.
      book: this.onReadPage ? book : undefined,
      sheet: this.scores.sheet(recordId, record, book, this.pageRecordsMap()),
      saveScores: (mine) => this.store.setScores(recordId, mine),
      save: (fields, delay) => {
        this.store.edit(recordId, fields, delay);
        if (!('rating' in fields)) return;
        const host = this.cardOf(card)!;
        if (this.onReadPage) host.querySelector('.sc')!.innerHTML = scoreHtml(this.store.records.get(recordId)?.rating);
        else this.dress(host);
      },
      flush: () => this.store.flush(recordId),
    });
    return { kind: 'mine', card, panel: editor.element, recordId, editor };
  }

  /** Removes the opened block without redrawing the list. */
  private drop() {
    if (!this.opened) return;
    const { panel, recordId } = this.opened;
    this.opened = null;
    if (recordId) this.store.flush(recordId);
    panel.remove();
    this.list.querySelectorAll('[aria-expanded="true"]').forEach((button) => {
      button.setAttribute('aria-expanded', 'false');
      if (button.matches('.tog')) button.textContent = '展开';
    });
  }

  private close(goBack: boolean) {
    const { card } = this.opened!;
    this.drop();
    if (this.onReadPage) {
      this.drawFilters(true);
      this.draw();
    }
    if (!goBack) return;
    this.focusCard(card);
  }

  /** Puts the opened block under its card's row, with the pointer below the card. */
  private place(host: HTMLElement) {
    const { panel } = this.opened!;
    panel.hidden = true;
    const row = [...this.list.children].filter((item) => item !== panel && (item as HTMLElement).offsetTop === host.offsetTop);
    panel.hidden = false;
    const last = row[row.length - 1];
    if (last.nextElementSibling !== panel) last.after(panel);
    this.listWidth = this.list.clientWidth;
    const cover = host.classList.contains('wide') ? host.offsetWidth / 4 : host.offsetWidth / 2;
    const middle = host.offsetLeft - this.list.offsetLeft + cover;
    panel.style.setProperty('--x', `${middle}px`);
  }

  // Phones fire resize whenever the address bar or keyboard moves; touching the block then would
  // drop the scroll position and the cursor, so only a new width counts.
  private replace() {
    const host = this.opened && this.cardOf(this.opened.card);
    if (host && this.list.clientWidth !== this.listWidth) this.place(host);
  }
}
