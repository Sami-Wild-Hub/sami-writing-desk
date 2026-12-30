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

type Shelf = { stats?: Record<string, [number, number]>; lengths?: Record<string, number>; priority: string[]; pairs: Record<string, string[]> };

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

function shelfFilters(books: LibraryBook[], shelf: Shelf) {
  const get = (b: LibraryBook) => b.tags?.人物关系 ??
    Object.keys(shelf.pairs).filter(pair => shelf.pairs[pair].includes(b.title));
  const order = [...new Set([...Object.keys(shelf.pairs), ...books.flatMap(get)])];
  // A page count in the book file wins; the sealed snapshot covers books without one.
  const length = {
    key: '篇幅',
    get: (b: LibraryBook) => {
      const index = b.pages ? lengthOf(b.pages) : shelf.lengths?.[goodreadsId(b) ?? ''];
      return index === undefined ? [] : [LENGTHS[index]];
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
  root.innerHTML = `<div class="lib-page"><header class="lib-bar"><h1>Library</h1>` +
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
      return renderCard(book, index, id ? shelf.stats?.[id] : undefined);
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
