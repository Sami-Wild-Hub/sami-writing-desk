// Mounts the /library/ page: household auth gate, then the books and read records from RTDB.
import { get, ref } from 'firebase/database';
import {
  FirebaseHouseholdSession,
  hasCompleteFirebaseConfig,
  type FirebaseConfig,
  type HouseholdSessionStatus,
} from '../householdSession.ts';
import { mountGate } from '../archive/gate.ts';
import { esc } from '../archive/ui.ts';
import { ReadStore } from './readStore.ts';
import { bookLang, parseLibraryPayload, parseReadRatings, type LibraryLang } from './schema.ts';
import { readShelf } from './shelf.ts';
import { LibraryView } from './view.ts';

export function mountLibrary(config: Partial<FirebaseConfig>) {
  const authRoot = document.getElementById('library-auth')!;
  const appRoot = document.getElementById('library-app')!;
  if (!hasCompleteFirebaseConfig(config)) {
    mountGate(authRoot, null);
    return;
  }

  const lang: LibraryLang = appRoot.dataset.lang === 'zh' ? 'zh' : 'en';
  const langLinks: Record<LibraryLang, string> = {
    en: appRoot.dataset.enHref || '/library/',
    zh: appRoot.dataset.zhHref || '/library/zh/',
  };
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
      const home = `households/${config.householdId}`;
      const [library, read] = await Promise.all(['library', 'libraryRead'].map((node) => get(ref(session.database, `${home}/${node}`))));
      const allBooks = parseLibraryPayload(library.val());
      const books = allBooks.filter((book) => bookLang(book) === lang);
      const shelf = await readShelf(books);
      if (loadedUid !== uid) return;
      const store = new ReadStore(session.database, `${home}/libraryRead`, uid, read.val());
      const view = new LibraryView(appRoot, books, shelf, store, parseReadRatings(library.val()), { lang, allBooks, langLinks });
      cleanupView = () => { view.dispose(); store.dispose(); };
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
