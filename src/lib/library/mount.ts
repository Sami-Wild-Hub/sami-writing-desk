// Mounts the /library/ page: household auth gate, RTDB fetch, filtering, search, and detail panel.
import { connectFolio, savedInFolio } from './folio.ts';
import { get, ref } from 'firebase/database';
import {
  FirebaseHouseholdSession,
  hasCompleteFirebaseConfig,
  type FirebaseConfig,
  type HouseholdSessionStatus,
} from '../householdSession.ts';
import { mountGate } from '../archive/gate.ts';
import { esc } from '../archive/ui.ts';
import { parseLibraryPayload, type LibraryBook } from './schema.ts';
import { FILTERS, LENGTHS, lengthOf, renderCard, renderFilters, renderPanelInner } from './render.ts';

const ALL_NOVELS = '全部小说';
const NOVEL_KEY = 'library-novel';

type Shelf = { stats?: Record<string, [number, number]>; pages?: Record<string, number>; priority: string[]; pairs: Record<string, string[]> };

// The public bundle must not contain private character names. This snapshot is
// sealed with the shared source chat UUID from the household-only book cards.
// Prefer explicit pair tags when the private publisher provides them.
async function readShelf(books: LibraryBook[]): Promise<Shelf> {
  const empty: Shelf = { priority: [], pairs: {} };
  const ids = new Set(books.filter(b => ['The Partners', 'Old Sins', 'Tanamera',
    'Rich Man, Poor Man', 'The Rich Are Different'].includes(b.title))
    .flatMap(b => (b.chats ?? []).map(c => c[1])));
  if (!ids.size || !globalThis.crypto?.subtle) return empty;
  const bytes = Uint8Array.from(atob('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'), c => c.charCodeAt(0));
  for (const id of ids) {
    try {
      const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id));
      const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
      const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12));
      return JSON.parse(new TextDecoder().decode(data));
    } catch { /* Other discussions may also be linked to these books. */ }
  }
  return empty;
}

const goodreadsId = (book: LibraryBook) => book.links?.Goodreads?.match(/\/book\/show\/(\d+)/)?.[1];

// A page count in the book file wins; the sealed snapshot covers books without one.
const pagesOf = (book: LibraryBook, shelf: Shelf) => book.pages ?? shelf.pages?.[goodreadsId(book) ?? ''];

function shelfFilters(books: LibraryBook[], shelf: Shelf) {
  const get = (b: LibraryBook) => b.tags?.人物关系 ??
    Object.keys(shelf.pairs).filter(pair => shelf.pairs[pair].includes(b.title));
  const order = [...new Set([...Object.keys(shelf.pairs), ...books.flatMap(get)])];
  const length = {
    key: '篇幅',
    get: (b: LibraryBook) => {
      const pages = pagesOf(b, shelf);
      return pages ? [LENGTHS[lengthOf(pages)]] : [];
    },
    order: LENGTHS,
  };
  return [FILTERS[0], length, { key: '人物关系', get, order }, ...FILTERS.slice(1)];
}

function compareBooks(a: LibraryBook, b: LibraryBook, priority: string[]) {
  const position = (book: LibraryBook) => {
    const index = priority.indexOf(book.title);
    return index < 0 ? priority.length : index;
  };
  return position(a) - position(b) || (b.recommend ?? -1) - (a.recommend ?? -1);
}

function renderLibraryView(root: HTMLElement, books: LibraryBook[], shelf: Shelf, uid: string) {
  const groups = shelfFilters(books, shelf);
  root.innerHTML = `<div class="lib-page"><header class="lib-bar"><h1>阿毛书屋</h1>` +
    `<select id="novel" aria-label="为哪本小说找书"></select>` +
    `<input type="search" id="lib-search" placeholder="书名、作者" aria-label="搜索书名、作者"></header>` +
    `<button type="button" class="lib-ftab" aria-controls="f" aria-expanded="false">筛选<b></b></button>` +
    `<aside class="lib-filters" id="f"></aside><section class="lib-grid" aria-label="推书列表"></section></div>`;

  const page = root.querySelector<HTMLElement>('.lib-page')!;
  const novelSelect = root.querySelector<HTMLSelectElement>('#novel')!;
  const searchInput = root.querySelector<HTMLInputElement>('#lib-search')!;
  const filtersEl = root.querySelector<HTMLElement>('#f')!;
  const filterTab = root.querySelector<HTMLButtonElement>('.lib-ftab')!;
  const grid = root.querySelector<HTMLElement>('.lib-grid')!;

  const names = [...new Set(books.flatMap((b) => b.novels ?? []))];
  const options = [...names, ALL_NOVELS];
  novelSelect.innerHTML = options
    .map((n) => `<option value="${esc(n)}">${n === ALL_NOVELS ? ALL_NOVELS : `《${esc(n)}》`}</option>`)
    .join('');
  let saved: string | null = null;
  try { saved = localStorage.getItem(NOVEL_KEY); } catch { /* ignore storage restrictions */ }
  novelSelect.value = saved === ALL_NOVELS || (saved && names.includes(saved)) ? saved : options[0];

  const inNovel = (b: LibraryBook) => !b.mine?.read && (novelSelect.value === ALL_NOVELS || (b.novels ?? []).includes(novelSelect.value));
  let openIndex: number | null = null;

  const shut = () => {
    grid.querySelector('.panel')?.remove();
    grid.querySelectorAll<HTMLButtonElement>('.tog').forEach((btn) => {
      btn.textContent = '展开';
      btn.setAttribute('aria-expanded', 'false');
    });
  };

  // Puts the panel under its card's row. A panel already in place stays in the DOM: phones fire
  // resize whenever the address bar hides, and re-inserting it would drop the scroll position.
  const placePanel = (panel: HTMLElement, cardEl: HTMLElement) => {
    const cards = [...grid.querySelectorAll<HTMLElement>('.lib-card')];
    const cols = Math.max(1, getComputedStyle(grid).gridTemplateColumns.split(' ').length);
    const at = cards.indexOf(cardEl);
    const rowEnd = cards[Math.min(cards.length - 1, at - (at % cols) + cols - 1)];
    if (rowEnd.nextElementSibling !== panel) rowEnd.after(panel);
    panel.style.setProperty('--x', `${cardEl.offsetLeft - panel.offsetLeft + cardEl.offsetWidth / 2}px`);
  };

  const showPanel = (index: number) => {
    shut();
    openIndex = index;
    const toggle = grid.querySelector<HTMLButtonElement>(`.tog[data-i="${index}"]`);
    if (!toggle) { openIndex = null; return; }
    const book = books[index];
    const panel = document.createElement('section');
    panel.className = 'panel';
    panel.dataset.cat = book.category;
    panel.setAttribute('aria-label', book.title);
    panel.innerHTML = renderPanelInner(book);
    placePanel(panel, toggle.closest<HTMLElement>('.lib-card')!);
    toggle.textContent = '收起';
    toggle.setAttribute('aria-expanded', 'true');
    panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };

  const draw = () => {
    const query = searchInput.value.toLowerCase();
    const active: Record<string, string[]> = {};
    filtersEl.querySelectorAll<HTMLInputElement>(':checked').forEach((input) => {
      const k = input.dataset.k!;
      (active[k] ??= []).push(input.value);
    });
    filterTab.querySelector('b')!.textContent = String(Object.values(active).flat().length || '');
    const matched = books
      .map((book, index) => [book, index] as const)
      .filter(([book]) => inNovel(book) &&
        `${book.title}${book.author}`.toLowerCase().includes(query) &&
        Object.entries(active).every(([k, vals]) => {
          const group = groups.find((f) => f.key === k);
          return group ? vals.some((v) => group.get(book).includes(v)) : true;
        }));
    matched.sort(([a], [b]) => compareBooks(a, b, shelf.priority));
    grid.innerHTML = matched.map(([book, index]) => {
      const id = goodreadsId(book);
      return renderCard(book, index, book.goodreads ?? (id ? shelf.stats?.[id] : undefined), pagesOf(book, shelf));
    }).join('') || '<p class="lib-empty">没有符合的书</p>';
  };

  const syncFilters = () => {
    const showPairs = novelSelect.value === ALL_NOVELS ||
      books.some(b => inNovel(b) && shelf.priority.includes(b.title)) ||
      books.some(b => inNovel(b) && b.tags?.人物关系?.length);
    filtersEl.innerHTML = renderFilters(books, inNovel, groups.filter((g) => showPairs || g.key !== '人物关系'));
  };
  syncFilters();
  draw();

  page.addEventListener('input', (event) => {
    openIndex = null;
    if (event.target === novelSelect) {
      try { localStorage.setItem(NOVEL_KEY, novelSelect.value); } catch { /* ignore */ }
      syncFilters();
    }
    draw();
  });
  // Phone only: the left-edge tab slides the filters in; tapping the backdrop (the page itself) closes them.
  page.addEventListener('click', (event) => {
    const onTab = filterTab.contains(event.target as Node);
    if (!onTab && event.target !== page) return;
    const open = onTab && !page.classList.contains('filters-open');
    page.classList.toggle('filters-open', open);
    filterTab.setAttribute('aria-expanded', String(open));
  });
  grid.addEventListener('click', (event) => {
    if ((event.target as Element).closest('.shut')) {
      const card = grid.querySelector(`.tog[data-i="${openIndex}"]`)?.closest('.lib-card');
      openIndex = null;
      shut();
      card?.scrollIntoView({ block: 'nearest' });
      return;
    }
    const toggle = (event.target as Element).closest<HTMLButtonElement>('.tog');
    if (!toggle) return;
    const idx = Number(toggle.dataset.i);
    if (openIndex === idx) { openIndex = null; shut(); }
    else showPanel(idx);
  });
  const onResize = () => {
    const panel = grid.querySelector<HTMLElement>('.panel');
    const cardEl = grid.querySelector(`.tog[data-i="${openIndex}"]`)?.closest<HTMLElement>('.lib-card');
    if (panel && cardEl) placePanel(panel, cardEl);
  };
  window.addEventListener('resize', onResize);
  const disconnect = connectFolio(grid, books, uid, () => {
    openIndex = null;
    const selected = new Set([...filtersEl.querySelectorAll<HTMLInputElement>(':checked')].map(i => i.value));
    syncFilters();
    filtersEl.querySelectorAll<HTMLInputElement>('input').forEach(i => { i.checked = selected.has(i.value); });
    draw();
  });
  return () => { disconnect(); window.removeEventListener('resize', onResize); };
}

export function mountLibrary(config: Partial<FirebaseConfig>) {
  const authRoot = document.getElementById('library-auth')!;
  const appRoot = document.getElementById('library-app')!;
  if (!hasCompleteFirebaseConfig(config)) {
    mountGate(authRoot, null);
    return;
  }

  const session = new FirebaseHouseholdSession(config);
  const updateGate = mountGate(authRoot, session);
  let loadedUid = '';
  let cleanupView: (() => void) | undefined;

  const clearView = () => {
    cleanupView?.();
    cleanupView = undefined;
    appRoot.replaceChildren();
  };

  const loadBooks = async (uid: string) => {
    clearView();
    appRoot.innerHTML = '<div class="lib-state" role="status">正在加载书单…</div>';
    try {
      const snap = await get(ref(session.database, `households/${config.householdId}/library`));
      if (loadedUid !== uid) return;
      const all = parseLibraryPayload(snap.val());
      const unread = all.filter((book) => !book.mine?.read && !savedInFolio(uid, book));
      const shelf = await readShelf(all);
      if (loadedUid !== uid) return;
      cleanupView = renderLibraryView(appRoot, unread, shelf, uid);
    } catch (error) {
      if (loadedUid !== uid) return;
      const message = error instanceof Error ? error.message : String(error);
      appRoot.innerHTML = `<div class="lib-state lib-error" role="alert"><p>书单加载失败：${esc(message)}</p>` +
        '<button type="button" class="lib-retry">重试</button></div>';
      appRoot.querySelector('.lib-retry')?.addEventListener('click', () => void loadBooks(uid));
    }
  };

  session.subscribe((status: HouseholdSessionStatus) => {
    updateGate(status);
    const connected = status.connection === 'connected';
    authRoot.hidden = connected;
    appRoot.hidden = !connected;
    if (!connected) {
      loadedUid = '';
      clearView();
      return;
    }
    const uid = status.uid ?? '';
    if (loadedUid !== uid) {
      loadedUid = uid;
      void loadBooks(uid);
    }
  });
}
