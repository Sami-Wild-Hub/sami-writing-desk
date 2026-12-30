// Mounts the /library/ page: household auth gate, RTDB fetch, filtering, search, and detail panel.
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
import { categoryColor, FILTERS, renderCard, renderFilters, renderPanelInner } from './render.ts';

const ALL_NOVELS = '全部小说';
const NOVEL_KEY = 'library-novel';

type Shelf = { priority: string[]; pairs: Record<string, string[]> };

// The public bundle must not contain private character names. This snapshot is
// sealed with the shared source chat UUID from the household-only book cards.
// Prefer explicit pair tags when the private publisher provides them.
async function readShelf(books: LibraryBook[]): Promise<Shelf> {
  const empty: Shelf = { priority: [], pairs: {} };
  const ids = new Set(books.filter(b => ['The Partners', 'Old Sins', 'Tanamera',
    'Rich Man, Poor Man', 'The Rich Are Different'].includes(b.title))
    .flatMap(b => (b.chats ?? []).map(c => c[1])));
  if (!ids.size || !globalThis.crypto?.subtle) return empty;
  const bytes = Uint8Array.from(atob('cuuY2snjHKqFSsOoLUzB5aA5Oyv2z12cjboRz84nrTzpzRWWCNwjYzwDU2S2dXRYNdH04+Eli0/2UkuXh1ZipKs5SqI+tFM7M2DtBwnm7lpq6IvJBp399wElzsQWj4ORsu0Lj7GPvre+ipGTgt3YTgUUC+Z+2QRVO534goIOa2LPSBxrT+k3SJHOdeZroYhv7WpHh7FvjMtNW+/Vg5vLHKRjyoY679v9gJ7AYbCMZ+CPCrPVvp5VgWrRGmo+LREKv0vSF4zOiCpjLs/Re1fGU2oFZtgL9fH+GWzR3k9aW1bT5CeaQ5+3MGwRv3FQvAWIPNYamP0YVnJbvs/ovgglY9P5UkPdjIYCI0bC/cLkv1NlinDuGGp61nenyJelC8y/mSN/bIukmWz5sqTgLoACx5+J1dR4HazBQ5Gtty4Pmk+MAjjEE87Y4DyprHMiiwd8HwSz582FnvuwasK06fjJIEEMzxYqkwcbqXA+k5ccKOHZhYzLl/mNJ2pEvq2W+B7eRYvipINMuZ/iaKgwktK0yZk7eSlivWgisthO1h5c+/BvVVkyasyj25b0dvf5SLJ70gH0qKpLeE9U9O31xLhZGorZ85h9FTWaaWLe5WvXZ3DLKtND13/rB31ozIbaB4nq+1mUdvHbbx+JdmmWWNfH47Z9kdRmfsdTGXWV2TxVK8z5lxtpukdX8qA+XX/TMZAlJwkpZzFGEm0N2cwOT8uaj+Q25og87J3JyyNK5iVzQTu4MHz9aboT4BMXchyTEaBDBNB4bMPwbI2sKkwVqU5ADznf7+A0/79ODx+lxt8/WbqxTWkT+8mvGD+69YIlkK24C6hKvSvLTK1ppOSb19B17JLtZz0vDnrYrzCludKYf4sGtZdy3FadxBB0yRVoBv+g3GCkAbxOvSaLqIF521XM2XZqb0GyX56em84pcWYvh5uE97IFKDzYW1bvIigFGkaBEBl/Sg8tvRxJ+9bghbMuAsw/6xFe7MckDZHLqmQIuf+Fgd8LEU+J3AI5hUvU7tKLHwAHMX6kqb6zA6dU3n0saW3bPkrgLRw6L6z7K21gcqazH7FBPST+wThION/fuwt/tfLq5HMZcmf65JJY1GJftjFEtksTRmlqmsJjyPWBXxEtDi7IXOTCY1tKV8i1HVc4TzTzUbS9OuGO6n5rEXKIUMGm/l93JHFF9Z9mmRtnW27uNqZZN21aN4w+sv3KhOvcgGqR19ZRcVjrEyziZnT/UIi/YgFwKpjQTNh9uyF6pVlh6D6pa6F0XWv5s91xLqJ5+AwE9ILpjen8iiZNeANKTR8DcV14fYbv6ob2Z7BzR1GQxxZ+jxcMzpmHEc43lSqPlOiO0mqOFEbTxaMXfkRoJg4Rwugq6y/jEk3IGdBjiHcpVWQnXto6VJzpR0hWIhdDEVEMZKo+r4tQgtFd1lsLIOlYr2jZgyjztWbVhYLjGc5n8Ud9Hl8SblCbgMIDHWBYJXnqgpZzzgCjyjnrSRK6c83JqoYcwq0iGzb3UHvVExVHw7p//sJx5DUXTsKnOtiOrDUQRGPpIz169eMrHSvk9iTdkGjNQikHVl4kDQkoXTzEl/DgRLkyRCtmh9Q/OX6813UgNcdSEtK1+MhurC7OxV1btkI='), c => c.charCodeAt(0));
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

function shelfFilters(books: LibraryBook[], shelf: Shelf) {
  const get = (b: LibraryBook) => b.tags?.人物关系 ??
    Object.keys(shelf.pairs).filter(pair => shelf.pairs[pair].includes(b.title));
  const order = [...new Set([...Object.keys(shelf.pairs), ...books.flatMap(get)])];
  return [FILTERS[0], { key: '人物关系', get, order }, ...FILTERS.slice(1)];
}

function compareBooks(a: LibraryBook, b: LibraryBook, priority: string[]) {
  const position = (book: LibraryBook) => {
    const index = priority.indexOf(book.title);
    return index < 0 ? priority.length : index;
  };
  return position(a) - position(b) || (b.recommend ?? -1) - (a.recommend ?? -1);
}

function renderLibraryView(root: HTMLElement, books: LibraryBook[], shelf: Shelf) {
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

  const inNovel = (b: LibraryBook) => novelSelect.value === ALL_NOVELS || (b.novels ?? []).includes(novelSelect.value);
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
    panel.style.setProperty('--t', categoryColor(book.category));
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
    grid.innerHTML = matched.map(([book, index]) => renderCard(book, index)).join('') || '<p class="lib-empty">没有符合的书</p>';
  };

  const syncFilters = () => {
    const showPairs = novelSelect.value === ALL_NOVELS ||
      books.some(b => inNovel(b) && shelf.priority.includes(b.title)) ||
      books.some(b => inNovel(b) && b.tags?.人物关系?.length);
    filtersEl.innerHTML = renderFilters(books, inNovel, showPairs ? groups : FILTERS);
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
  return () => window.removeEventListener('resize', onResize);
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
      const unread = all.filter((book) => !book.mine?.read);
      const shelf = await readShelf(all);
      if (loadedUid !== uid) return;
      cleanupView = renderLibraryView(appRoot, unread, shelf);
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
