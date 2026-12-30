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

function renderLibraryView(root: HTMLElement, books: LibraryBook[]) {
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
          const group = FILTERS.find((f) => f.key === k);
          return group ? vals.some((v) => group.get(book).includes(v)) : true;
        }));
    grid.innerHTML = matched.map(([book, index]) => renderCard(book, index)).join('') || '<p class="lib-empty">没有符合的书</p>';
  };

  const syncFilters = () => { filtersEl.innerHTML = renderFilters(books, inNovel); };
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
      cleanupView = renderLibraryView(appRoot, unread);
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
