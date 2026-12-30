import type { LibraryBook } from './schema.ts';

const origin = 'https://folio-reading-log-hz.han-zou-3143.chatgpt.site';
const gidOf = (b: LibraryBook) => b.links?.Goodreads?.match(/\/book\/show\/(\d+)/)?.[1];
const key = (uid: string, gid: string) => 'desk:folio:' + uid + ':' + gid;

export function savedInFolio(uid: string, book: LibraryBook) {
  const gid = gidOf(book);
  try { return !!gid && localStorage.getItem(key(uid, gid)) === 'read'; }
  catch { return false; }
}

export function connectFolio(grid: HTMLElement, books: LibraryBook[], uid: string, refresh: () => void) {
  const notice = document.createElement('div');
  notice.setAttribute('role', 'status');
  notice.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:#203747;color:white;padding:12px 18px;border-radius:10px;z-index:30;width:max-content;max-width:90vw';
  notice.hidden = true;
  grid.parentElement!.append(notice);
  let timer = 0;
  function report(message: string) {
    notice.textContent = message;
    notice.hidden = false;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => { notice.hidden = true; }, 5000);
  }
  let cancel: (() => void) | undefined;
  function click(event: MouseEvent) {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-read]');
    if (!button) return;
    if (cancel) return report('请先完成上一本书的同步。');
    const book = books[Number(button.dataset.read)];
    const gid = gidOf(book);
    if (!gid) return;
    const nonce = crypto.randomUUID();
    const payload = encodeURIComponent(JSON.stringify({gid, nonce, title:book.title, author:book.author}));
    const popup = window.open(origin + '/#desk-read=' + payload, '_blank', 'popup,width=620,height=740');
    if (!popup) return report('请允许打开 Folio 窗口后重试。');
    button.disabled = true;
    button.textContent = '同步中…';
    const stop = () => {
      window.removeEventListener('message', receive);
      window.clearInterval(check);
      button.disabled = false;
      button.textContent = '读过';
      cancel = undefined;
    };
    function receive(e: MessageEvent) {
      if (e.origin !== origin || e.source !== popup || e.data?.nonce !== nonce) return;
      if (e.data.type === 'folio-ready') {
        popup?.postMessage({type:'desk-confirm', nonce}, origin);
      } else if (e.data.type === 'folio-saved') {
        stop();
        try { localStorage.setItem(key(uid, gid!), 'read'); } catch { /* Session only */ }
        book.mine = {rating:null, review:'', ...book.mine, read:true};
        refresh();
        report('《' + book.title + '》已同步到 Folio · 已读');
      } else if (e.data.type === 'folio-error') {
        stop();
        report('同步未确认，请检查 Folio 后重试。');
      }
    }
    const deadline = Date.now() + 180000;
    const check = window.setInterval(() => {
      if (popup.closed || Date.now() > deadline) {
        stop();
        report('未收到回执，请在 Folio 确认是否已保存。');
      }
    }, 1000);
    cancel = stop;
    window.addEventListener('message', receive);
  }
  grid.addEventListener('click', click);
  return () => {
    cancel?.();
    window.clearTimeout(timer);
    notice.remove();
    grid.removeEventListener('click', click);
  };
}
