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
import { categoryColor, FILTERS, renderCard, renderFilters, renderPanelInner } from './render.ts';

const ALL_NOVELS = '全部小说';
const NOVEL_KEY = 'library-novel';

type Shelf = { stats?: Record<string, [number, number]>; priority: string[]; pairs: Record<string, string[]> };

// The public bundle must not contain private character names. This snapshot is
// sealed with the shared source chat UUID from the household-only book cards.
// Prefer explicit pair tags when the private publisher provides them.
async function readShelf(books: LibraryBook[]): Promise<Shelf> {
  const empty: Shelf = { priority: [], pairs: {} };
  const ids = new Set(books.filter(b => ['The Partners', 'Old Sins', 'Tanamera',
    'Rich Man, Poor Man', 'The Rich Are Different'].includes(b.title))
    .flatMap(b => (b.chats ?? []).map(c => c[1])));
  if (!ids.size || !globalThis.crypto?.subtle) return empty;
  const bytes = Uint8Array.from(atob('y8O+/AXtyRgAZqne6Y1td3MUyY/T0x+Q2bX1GhxUVFEpl9M6N4uC+MFuUgg18WuD1U5zjCMjRN4F0x8k3m/4FNmMNp5OL7dM4690KCpIlxdHUSEnAaqPna+Pv+HJC/KRQcacTl5kartPhKxlnUVGCy7KtihAsuubQjjx33TzLjwx4luKPx3A8bHtVai7ivXaKWCk+GIj3EGc6opi9NSGB+vsUiS94RgFUcUForJcNpKBeXZ3pSLNEbhFMug70IRu/lfrZ1lOOzNHF3GkDK7bRQ+A0lZDip8ScrI/zdZTcmqysyeSyVKd5pHAbSrDG/87H3IqAXXnQgmdG7nrZ5LW86vhEf9keva/ZCKTyuhqsgWHKpCDLE1HxQo7wjq4JTE15zBUK9ag9Abw1sASILimy8yhKVgcNbv80DlxtWLRsOlJXzW+Ms+VhRGLBjqeCa3+FV8iA7BcCgDKvV+oKmiu9sUIs7RZ+hoTCCmvWLrLB+qCrayspZ6Hrdyj8nNP0LLALwQ1V5ylGztVjeXQymsgkVLpNS1+E0UnyuJ0Dn8iAFmKRiSM7A0Kpd/Vjwjec+3NsRpMC1EzhiHtwr+LBArPNWLm9HSqrau7xX2/fFvN8XIYYI9VFKp4S19Ve1liGlZRQwB+GlY9NQi2FMfxV8EVLkguDxpgNU4cVrJXfXUFKzNFPRp5FosVcBuBQAbJ/08wvLbOTphmdfuyUv/aUCMZKCeb+6hZmMOhmnQ0BNL8NJpTUEJ215ocoAFNw6shF60Owq77QgowRbs8ie1AjTpx7VPeKCBzvhrDS94P0qz7/deZXDD311TWFqKVLTQAMUoQ6RR4QARy0kNe9l6C/LsLOAIUWtVKGQ/gzVovgHRwJQM6wXhtPjowy2nPIXXfyIe4S4dwEZMlnhOvTmJg9nHuxuiOpq9MzGrxQdrkipdMZpju2i4q21lP1EGzcSuVfl0M2E1UKbLbvecy5S2ghpONnkN1T1NI0awvR2ihAcAdU8iqEeoj1v8EkRG++lsz/K++sIjqDWtFJtXHK7w52SojPAraJ1H9qk6jzXWfONLJeVf/PhEwzp5gkNCCDn4gggf9lb35OOXi/OQHjELIgIzApGX44PvixZCUL7fm9q4FpYIy+93BMrZrc5/g9XEZi3D3iZnWSlIaKG6uQqgmXffQB8cljdu/JhCuhOf/iAWLGUHZptqSAfLLQW1kaDm8i5owiZ2zV/s/3R+LNk5u+QqW1wPxpf8I12QzQlDm2P4dPnyRBJIiBPiFltM5UQRJ8vOz9poLYuCewgOB3EEPoCXu0KD3FnRVUKezfomKlh+6jeYQYDxbz1AhnCOVvDV3wUXseWs+GidM7VPR08FpM6McubWuC0R3lFx8dMO8iRhkjabRtTqUmyeWf4QX2eWlBaenZ8CQvxBF+27Ldg0uosQVsvjT/FhDRTnOt8aaiuwmPD+jboZROyP4o4ubJpob/uvdyJLEafntyVFponrwqB+R4XI4kbL9kuqAt7soEaRRcp/1GtA8XEeeAASMY92eAJpJe11LBsEdUHZnCCSG9RT1T968U1ILE19XP8+loFPT1mo/5+PFa+dXIqWEpmKVCts4Ev9YjbLnWFY0hCFzQRqNUUnvdbdajBJe3+B2S+Iz7GZirXZUnR3/IephLVeHgPawX2V1UWA/Tt3EdbulaUfiVyV/6mYBl9XTEw7N+0wZJDZIF2YJ7n8EzLXLYYa/0xTAWaq4rE3DUCSjPSTgaZzwYkdGz+ZAZlAfjOTILvLUua6yCwXJy7UXd50aHr4gLJk5ugPb427Af5oXAc+6oNObn1S/xc9ddIAnAIAA3+l+dm053MFs0SH7Z8LJgZM1q7CED3RphBCEzcSkF0pRcIz/rUrmkJagvjLOYLdEyLAXP1Ny/Z07A6aKqrvAFiqmQ8I0rRnb2ODIRMEaQ71MjxgJ/2QWj5wYF2SJjcWoeskP5rWd9kByE56DhdLbNRgWLQRad6CbSTrcgvCca1xkuGFJbVLfi2mUoakwZi1mZVn8cf+2gwdQwGd5bK9U42tEaah0HgaEf593tCnM+SJDoSoPjmToM537xd1Z1H5D+LWRHEN9/Ze99255Kd5J5H0wICXkBEZMB98bwOxQRl1OsBunSIOs7t6GEiYXv0MA/7zZxfdBjC5kCRscnsHHXWz8S290dHYNpzw3Lb3AujZ2ixpHWDHnT9b//u10UEorVYT13Dcz9M2xphcfiqKMDu7hwUtxSFdQs85PSuVLHcm9yPqltY0lKx2qyKTtzJ6ByNak7+gi7++Xy38PviZIyTLoO+mx6LufHcBVF6/EzE54UodIErT+lcn3uUCKXf0kc5pO/WU7AzBI9+sft3HPtAs2bsemM1aLPqAJWp7j3vbdVFL25nxu2jPQm16ZjuZXI8sC7aqghdef6HIOF8A65tEgFI9aLik0BqPiekwBrfOzdD5lZCRjtB4eZOHIIazLZd53XRxaU+U2ivRtBX+qvGjMLjhU3YjCeWiG/a4atYQwiGCUeYdIh9RgeKESl+oAOIXBsG/mAmLKxEtTW6kTdQb2HI07Q5mPqZE+DT2u11h8Ynwp+1ZOsiYN89GDr7p1TKooX6GQ0bTE87nDwMEatk677lMoiEuKtjdcLZfiVffj40MH1ZPl8rpTUsSIrUkvejJViPMsppJydbY2c+9i8Zh6bYjeanDyzjB6P+dUIFmkk+mdn25ZCyXHSnnjW3c9mvRkhPM2i2AVjn6guS3kMB8Fytsd6IreybY+ScVXnGAogDZkxB4FwCqjc+nlE1BFJ3SGoK84DzPVD1jQgv5OxhykYhkU/xUsDSGL8WpJIDZAlGty0iPPdkzFitRT3ylDYpQ0UjqDr8y7HTmxDx2+vGSznVBVgEBwXbij11xhp5owJ7QDlSxc2kYmYlfJKN6nWlRoCERFc0JxNZ0aGTVWNmtFbwW8IE8kTXSmfTBYWVHIngWUkRL+U3YBuX/5UZ7v3pvtSsEE7nIOl/xtTHt8vlWOiCXZUZJhulX/EfYqQqPnj7jbDRH1fxKFA3yTpdY3o7qaAdr5Gmb3QSf7gAhvAf+7YTPoQRYhG3DBCfW6dGHDYrs/0WuHvwNvxmZLEU/pQYzt+tgnn4N5G9FyTNJCs5t0MYxSXG8QzMsroA2LGmiB+kbccGSNi4cmikTdSn/B9VwMlKCpqk5G/9Nr+09K68CaBwQ1fRpMgatbQFT0Pzk0x8fHg2JNHzvvnXMTHurPGG5yYh4XAieS2PAdZ9Aq1bF5Bf4FFi/Zgr8YEwbitO9tnkU6tE6BN7qgXsXQzpQD2WxVk5ds+CSOkTUQlBCYZZQ9v6AMT8F9FK4lp0oABUC9f/4R38Y/XBQURlrMVkykc1YIKnBH288IGb3/QZvkJDBHCcghrplZxCIRD1t41hYns8aVOskG6HLFC1IMd+5m8KCp+1l/BBw2/bs3f+j9q3OscCgjVsjjVSfHLqvdzGpcK4YfK7BoaNW85rDtUCdpemlch0Q/hhSe8UJLVdyXjniAVAS0pbI/7k47ihKjphUOMFq/LsKGfu/Yebs3GMhKOkvCCvDVCstjWi7eLsLrckkVWpvBaAwM3jdKHy5i/kgQHlQNbDC604zDqwWDbX7u2r70nnTyEZP7H+IVuOOiY5MjycCyj2rvZvm5GdF/nBlebKcctt1mQEtbNgWg3QXBncsC2VW09zgmiMTgc3ZThwJWUCKr7fMsBdvRfG1Ij3XXUXUcng1tXa20zZ0N9c8bpbQKVDMx7bYTN9ai8EIjZkEKcmmNsBPtFG5cJaoCXnxMxiGiPPGOJmCHlKwz8q1wZ0oUQLpeve1tW8nb7nhukk7lS7VjEjSplrinF6G3p11c1XJn4CJHBMYpFEtALvPfLY8x0rSSuFonbuozZQaI6gggCzMc4xXpMS8is6HA899qUsO96o+skycGE/yeW7TP5Hm2hGL9YfVN8UhibGvUkurN35QKeLG+SkjWpInd+Z74rYbkDehkQ80sNTHxS1eYk6ymHHnrm9ViBFO1SUF4lozTuLCfGhunVC66pzLaixXkPC2AYJOGG+CgWFMrCCQx+hbsAIjvCyauUMzmAAFd+1OxVRl/tExgGGgejjTgDWMqZFaF0lwr9d65SojQ1UHd0qLQNc1ZFhX1oxg9eX8f/z8PbmEuYOVNIfKjdskiDOGTAnBBcEcyRKgmxZK+6mlMnI0jK+I7JJYhwlnlDQFNDqlgGm7yg9Lw3KyK8bKPkQ42oDZIMCZWe1vZ+vx46J1XcPLT7HIv6rV8t6bHrUAbMd0Sq0YZZ4F4N7SsbQPtqjd51zQ0PtnVshLxtDWWCaFyICrOqS/UH9fAjUEeSmapzLzFXUmy8cNOHqk9U9edCvNfxbZuMNdSuGY6aSCm8167V4zPzqkNJ+uSeCPqX+R1JYd9GG35G+Bbt/mPmYhP/O/9UJNCgupPtzH/ws8PGbq/ZkZU+3PGtRFhqb3UExyX/9b46Rr/Qh1WCXoB141qdn1v7HgKjL6VscnGVCUUsGCv4hXrEE+fyKfys4e0XaGCH65MB6x1hEyj5MddY7D7zFWORK1fAThth8TJWZivVI3stbpygAjhcRv8j5RGSDU+oRphewGbaDPn22sFjwmh13HDObK2RIIeufn6Q/PceZP7JWJnFLEbZEwsHVKDLHWghHwaeRiNEHVmvVjgDe1KhS4+eBk6u1WqLM/e3RIYzTJ2dF/IrJiTNyBdFR7wB8RSBg7+huYmwCmeL+S6bc6XzFyy3g+m61ITlUATsuXLt54Mh13bcgPOCabr71kDY9EUu7A7JqZHk6xbrQKaKVDtxh21bTc1ChJQ8usRScpZtj5orGgnS+513Io0jFkmPN6WlsO8UVKLavMOb457coTsE7DOxSLvLwt6kKU9AaVU5dCCL4U8GgwyY7RDVrkziWyQWtJCW0QUQzt2vmRge4CMqgtBDIPUa1pMCgNShoTnKl6qJZvm25SOBkNSekeA+ev5WqWsig2oq+xNh71/m5/4tR6aXwZzVNAB6bweZo4k8OPvWNQoS8qomhBJDSDCtJpsazlVeLIdhHWIrmFfKfQwyA8iYSxNi0+3GW5vBWMmbDHYclcguw4isZdaR12nVAcE5M7xi5NrHLtL/ogiduW3s9q+ZpYf17yRAR1ODYVbu4vAMSZbwhKlMwYD4BF/bxOA+jUIYVcPwajEERQjjGC966AN7xHmXLTZ69Rs6jHybiVoxcJy4IVIgHP2STUK1ps6Gk2QQyeH49oD3HFuIxRvCE0R8e9V40V0S1kFygDUkIdZ0jhV3QOwQNTmHZpbRezUoCzZfMbIkiWZz/g5aLlxs8vBoXcCx81zUqjUiA6EfnLv4Qq8ZqcyuHZ0WPiD1N9fn6Ecn0cvYg=='), c => c.charCodeAt(0));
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
    grid.innerHTML = matched.map(([book, index]) => {
      const id = book.links?.Goodreads?.match(/\/book\/show\/(\d+)/)?.[1];
      return renderCard(book, index, id ? shelf.stats?.[id] : undefined);
    }).join('') || '<p class="lib-empty">没有符合的书</p>';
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
