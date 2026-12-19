// 校稿台 view: history in the side column, and either the form for a new request (no doc)
// or one record (doc=<record id>). The form saves a queued request — a pasted or uploaded
// draft, or a chapter name for the watcher to fetch from Drive — and the record page follows
// it live: each step's status, links and reasons, resend buttons, then the items of both
// checks beside the draft. The unsent form is kept per book while signed in.
import { esc } from '../../archive/ui.ts';
import { flash, jumpTo, scrollToY } from '../../archive/motion.ts';
import type { NovelRoute } from '../../novelArchiveRoute.ts';
import type { CreateNovelView, NovelViewHost, ShowContext } from '../types.ts';
import { splitParagraphs } from './paragraphs.ts';
import { historyHtml, kbSyncHtml, resultHtml, scopeNote, statusHtml, when, type Filter, type KindFilter } from './render.ts';
import { checksOf, ENDED, newId, proofStore, queuedRecord, reportsOf, type KbSyncState, type ProofRecord } from './store.ts';
import { isModelId, MODELS, type ModelId } from './models.ts';
import { chapterName, nextTitle } from './compose.ts';
import { proofDraft, fields, signature, type DraftFields } from './draft.ts';
import { updateResult } from './result.ts';
import { ProofEditor } from './editor.ts';
import { displayTitle, proofTitle, recheckSources, recheckTitle, scopeOf } from './task.ts';

const ID = /^\d{8}-\d{6}-[0-9a-z]{4}$/;
interface ProofMemo {
  source: 'paste' | 'drive'; title: string; draft: string; driveName: string;
  /** 只查文字 (mechanical errors, 语病, wrong characters) instead of the full MC. */
  textOnly: boolean;
  models: ModelId[];
  titleEdited?: boolean;
  recheckOf?: string[];
  /** Per record: the report chosen for each check, and the item filter. */
  report: Record<string, Record<string, string>>; filter: Record<string, Filter>; kind: Record<string, KindFilter>; y?: number;
}

const failed = (error: unknown) => (error instanceof Error ? error.message : String(error));

class ProofPanel {
  private host: NovelViewHost;
  private store: ReturnType<typeof proofStore>;
  private st: ProofMemo;
  private side: HTMLElement;
  private list: HTMLElement;
  private main: HTMLElement;
  private records: ProofRecord[] = [];
  private loadError: Error | null = null;
  private ready: Promise<void>;
  private stop: () => void = () => {};
  private stopKb: () => void = () => {};
  private kbState: KbSyncState = { kb: null, pending: false };
  private kbRequesting = false;
  private open: ProofRecord | null = null;
  private shown = '';
  private visible = false;
  private local: ReturnType<typeof proofDraft>;
  private sending = false;
  private draftVersion = 0;
  private context: ShowContext | null = null;
  private disposed = false;
  private returnItem = '';
  private editor: ProofEditor | null = null;

  constructor(host: NovelViewHost) {
    this.host = host;
    this.store = proofStore(host.householdRef, host.slug);
    this.local = proofDraft(host.outlineDraftKey + ':proof', text => host.toast(text));
    const saved = this.local.load();
    this.st = (host.memo.state as ProofMemo | undefined) ?? { source: 'paste', title: '', draft: '', driveName: '', ...saved, textOnly: !!saved.textOnly, models: saved.recheckOf?.length && Array.isArray(saved.models) ? saved.models.filter(isModelId) : this.rememberedModels(!!saved.textOnly), report: {}, filter: {}, kind: {} };
    host.memo.state = this.st;
    const frame = document.createElement('div');
    frame.className = 'proof frame';
    frame.innerHTML = '<aside class="side" aria-label="校稿历史"><div class="side-body">' +
      `<a class="navlink new" href="${esc(host.href({ view: 'proof', doc: '' }))}" data-novel-view="proof">＋ 新校稿</a>` +
      '<h3>历史</h3><nav class="hist-list" aria-label="校稿历史"></nav></div></aside><div class="pmain"></div>';
    host.root.append(frame);
    this.side = frame.querySelector('.side')!;
    this.list = frame.querySelector('.hist-list')!;
    this.main = frame.querySelector('.pmain')!;
    this.side.prepend(host.sideHead());
    this.main.addEventListener('click', (event) => this.onClick(event));
    this.ready = new Promise((resolve) => {
      this.stop = this.store.watch((records) => {
        this.records = records;
        this.loadError = null;
        resolve();
        this.onRecords();
      }, (error) => {
        this.loadError = error;
        resolve();
      });
    });
    this.stopKb = this.store.watchKb((state) => {
      this.kbState = state;
      this.renderKb();
    }, () => {});
  }

  async show(route: NovelRoute, ctx: ShowContext) {
    this.context = ctx; this.draftVersion++;
    await this.ready;
    if (!ctx.latest()) return false;
    this.visible = true;
    if (this.loadError) {
      this.main.innerHTML = `<div class="perr" role="alert">读不到校稿历史：${esc(failed(this.loadError))}</div>`;
      return true;
    }
    this.open = this.records.find((r) => r.id === route.doc) ?? null;
    // Another view's page (doc) is left in the URL so the way back keeps it.
    if (!this.open && ID.test(route.doc)) {
      this.host.toast('找不到这条校稿记录，可能已删除');
      route.doc = '';
    }
    this.renderList();
    if (this.open) this.renderRecord(); else { this.shown = ''; this.renderCompose(); }
    window.scrollTo(0, ctx.restore ?? (ctx.via === 'pop' ? this.st.y ?? 0 : 0));
    return true;
  }

  /** A new version of the records arrived: refresh the list and the open record if it changed. */
  private onRecords() {
    if (!this.visible || this.loadError) return;
    this.renderList();
    if (!this.open) { if (!this.sending) this.prefillTitle(); return; }
    const next = this.records.find((r) => r.id === this.open!.id);
    if (!next) return;
    this.open = next;
    if (JSON.stringify(next) !== this.shown) this.renderRecord();
  }

  private renderList() {
    this.list.innerHTML = historyHtml(this.records, this.open?.id ?? '', (id) => this.host.href({ view: 'proof', doc: id }));
    this.side.querySelector('.new')!.toggleAttribute('aria-current', !this.open);
  }

  private head(title: string, meta = '', tools = '') {
    return '<div class="phead"><button type="button" class="btn only-phone" data-drawer>历史</button>' +
      `<h2>${esc(title)}</h2>${meta ? `<span class="meta">${meta}</span>` : ''}<span class="sp"></span>${tools}</div>`;
  }

  private renderCompose() {
    this.editor?.dispose(); this.editor = null;
    const recheck = !!this.st.recheckOf?.length;
    const drive = !recheck && this.st.source === 'drive';
    this.prefillTitle();
    const seg = (source: ProofMemo['source'], label: string) => `<button type="button" data-source="${source}" aria-pressed="${this.st.source === source}">${label}</button>`;
    delete this.main.dataset.record;
    const modelOptions = `<fieldset class="pmodels"><legend>校稿模型</legend>${MODELS.map((model) => `<label class="poption"><input type="checkbox" name="model" value="${model.id}"${this.st.models.includes(model.id) ? ' checked' : ''}>${esc(model.label)}</label>`).join('')}</fieldset>`;
    this.main.innerHTML = this.head(recheck ? '修改稿复校' : '新校稿', '', recheck ? '<button type="button" class="btn" data-cancel-recheck>取消复校</button>' : '') +
      `<section class="pkb" aria-label="KB 同步状态" aria-live="polite" data-kb-sync>${kbSyncHtml(this.kbState, this.kbRequesting)}</section>` +
      (recheck ? `<p class="hint">已载入当前修改后的正文，可在此粘贴最新版本。只报新出现的问题；原报告只用于去重，不再重复旧反馈。</p>` :
        `<div class="seg psource" role="group" aria-label="稿子从哪来">${seg('paste', '贴入或上传')}${seg('drive', '从 Drive 取')}</div>`) +
      (drive ? '<label class="field"><span>章节</span><input type="text" name="driveName" maxlength="200" placeholder="如：第22章" autocomplete="off"></label>' : '') +
      '<label class="field"><span>标题</span><input type="text" name="title" maxlength="100" placeholder="如：C23 初稿" autocomplete="off"></label>' +
      (drive
        ? '<p class="hint">后台让本机 Luna 用 Google Drive 只读查找这一章，取到后接着校。</p>'
        : '<label class="field"><span>新稿</span><textarea name="draft" rows="16" placeholder="把新稿贴在这里"></textarea></label>' +
          '<p class="hint">每个非空行算一段，# 开头的标题行不算。</p>') +
      modelOptions + '<label class="poption"><input type="checkbox" name="textOnly">只查文字</label>' +
      `<div class="prow-tools">${drive ? '' : '<label class="btn file">上传文件<input type="file" accept=".txt,.md,text/plain,text/markdown"></label><span class="count" data-count></span>'}` +
      `<span class="sp"></span><button type="button" class="btn primary" data-send>${recheck ? '发送复校' : '发送校稿'}</button></div>` +
      `<p class="hint" data-scope-hint>${this.st.textOnly ? '只查文字：机械错误、语病、错别字；对白、口语和有意的文学表达不算语病，不查情节设定' + (recheck ? '，不读取历史 KB 或其他章节。' : '。') : '查所有：完整 MC，文字之外还查连续性、人物、世界设定、推演、资料补充。'}${recheck ? '' : '每个勾选的模型分别校稿，结果回来自动显示。'}</p>` +
      '<p class="perr" role="alert" data-err hidden></p>';
    const bind = (name: 'title' | 'draft' | 'driveName', after = () => {}) => {
      const field = this.main.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name=${name}]`);
      if (!field) return;
      field.value = this.st[name];
      field.addEventListener('input', () => { this.st[name] = field.value; after(); this.persistDraft(); });
    };
    const count = this.main.querySelector<HTMLElement>('[data-count]');
    const recount = () => {
      const n = splitParagraphs(this.st.draft).length;
      if (count) count.textContent = n ? `${n} 段` : '';
    };
    bind('title', () => { this.st.titleEdited = !!this.st.title.trim(); this.prefillTitle(); });
    bind('driveName', () => this.prefillTitle());
    bind('draft', recount);
    const textOnly = this.main.querySelector<HTMLInputElement>('[name=textOnly]')!;
    textOnly.checked = this.st.textOnly;
    textOnly.addEventListener('change', () => {
      if (!recheck) this.rememberModels(this.st.textOnly, this.st.models);
      this.st.textOnly = textOnly.checked;
      if (!recheck) this.st.models = this.rememberedModels(this.st.textOnly);
      this.persistDraft(); this.renderCompose();
    });
    this.main.querySelectorAll<HTMLInputElement>('[name=model]').forEach((input) => input.addEventListener('change', () => {
      this.st.models = [...this.main.querySelectorAll<HTMLInputElement>('[name=model]:checked')].map((item) => item.value).filter(isModelId);
      if (!recheck) this.rememberModels(this.st.textOnly, this.st.models);
      this.persistDraft();
    }));
    this.sendState();
    recount();
    this.main.querySelector<HTMLInputElement>('[type=file]')?.addEventListener('change', event => void this.upload(event.target as HTMLInputElement));
  }

  private persistDraft() { this.draftVersion++; this.local.save(this.st); }
  private sendState() {
    const button = this.main.querySelector<HTMLButtonElement>('[data-send]');
    if (button) { button.disabled = this.sending; button.textContent = this.sending ? '发送中…' : this.st.recheckOf?.length ? '发送复校' : '发送校稿'; }
  }
  private async upload(input: HTMLInputElement) {
    const file = input.files?.[0]; if (!file) return;
    const version = ++this.draftVersion, before = fields(this.st);
    try {
      const text = await file.text();
      if (version !== this.draftVersion || !input.isConnected || !this.visible || this.disposed) {
        if (!this.disposed) this.host.toast('读取期间已继续编辑或离开，保留了原来的稿子；可重新上传');
        return;
      }
      this.st.draft = text;
      if (!this.st.title.trim()) { this.st.title = file.name.replace(/\.(txt|md)$/i, ''); this.st.titleEdited = true; }
      this.persistDraft(); this.renderCompose();
      const uploaded = signature(this.st);
      if (before.draft) this.host.toast('已载入文件', { label: '撤销', action: () => {
        if (this.disposed || signature(this.st) !== uploaded) return this.host.toast('已继续编辑，保留当前稿子');
        Object.assign(this.st, before); this.persistDraft(); if (this.visible && !this.open) this.renderCompose();
      } });
    } catch (error) {
      if (input.isConnected) { const err = this.main.querySelector<HTMLElement>('[data-err]')!; err.hidden = false; err.textContent = '读取文件失败，原稿仍保留：' + failed(error); }
    } finally { input.value = ''; }
  }

  private prefillTitle() {
    if (this.st.source !== 'drive' || this.st.titleEdited) return;
    this.st.title = nextTitle(this.st.driveName, this.records);
    const title = this.main.querySelector<HTMLInputElement>('[name=title]');
    if (title) title.value = this.st.title;
  }

  private async send(button: HTMLButtonElement) {
    if (this.sending) return;
    const err = this.main.querySelector<HTMLElement>('[data-err]')!;
    const recheck = this.st.recheckOf;
    const source = recheck?.length ? 'paste' : this.st.source;
    const checks = this.st.models.filter(isModelId);
    const title = this.st.title.trim();
    const driveName = chapterName(this.st.driveName);
    const problem = !checks.length ? '至少勾选一个校稿模型。'
      : !title ? '先写个标题，如「C23 初稿」。'
      : source === 'paste' && !splitParagraphs(this.st.draft).length ? '新稿是空的。'
        : source === 'drive' && !driveName.trim() ? '写上要取的章节名，如「第22章」。' : '';
    err.hidden = !problem;
    err.textContent = problem;
    if (problem) return;
    const now = Date.now();
    const record = queuedRecord({ id: newId(now), title: recheck?.length ? recheckTitle(title, recheck, this.st.textOnly ? 'text' : 'all') : proofTitle(title, this.st.textOnly ? 'text' : 'all'), createdAt: now, source, draft: this.st.draft, driveName, skipProse: false }, checks);
    const submitted = signature(this.st), context = this.context;
    this.sending = true;
    button.disabled = true;
    button.textContent = '发送中…';
    try {
      await this.store.create(record);
    } catch (error) {
      if (err.isConnected) { err.hidden = false;
      err.textContent = `没发出去：${failed(error)}。内容还在框里，可以再试。`;
      } else this.host.toast('没发出去，草稿仍保留：' + failed(error));
      return;
    } finally {
      this.sending = false; this.sendState();
    }
    const unchanged = signature(this.st) === submitted && (!this.disposed || signature(this.local.load() as DraftFields) === submitted);
    if (unchanged) {
      this.st.title = this.st.draft = this.st.driveName = ''; this.st.titleEdited = false; this.st.textOnly = false; this.st.models = this.rememberedModels(false); delete this.st.recheckOf; this.persistDraft();
    }
    if (unchanged && !this.disposed && this.visible && !this.open && context?.latest()) this.host.go({ view: 'proof', doc: record.id }, 'nav');
    else this.host.toast('校稿已发送', { label: '打开记录', action: () => this.host.go({ view: 'proof', doc: record.id }, 'nav') });
  }

  private renderRecord() {
    const record = this.open!;
    if (!this.editor || this.editor.id !== record.id || this.editor.source !== (record.draft ?? '')) {
      this.editor?.dispose();
      this.editor = new ProofEditor(this.main, record, `${this.host.outlineDraftKey}:proof-edit:${record.id}`, text => this.host.toast(text), () => this.renderRecord());
    }
    this.editor.record = record;
    const paras = this.editor.paras;
    const from = record.source === 'drive' ? `Drive：${esc(record.driveName ?? '')}` : '贴入';
    const meta = `${esc(when(record.createdAt))} · ${from} · ${paras.length ? `${paras.length} 段` : '待取稿'}${scopeNote(record) ? ` · ${scopeNote(record)}` : ''}`;
    // While the watcher works on a record it is not deleted (its writes would bring parts back).
    const idle = record.status === 'queued' || ENDED.includes(record.status);
    const tools = idle ? (ENDED.includes(record.status) && reportsOf(record).length && paras.length ? '<button type="button" class="btn primary" data-recheck>修改稿复校</button>' : '') + '<button type="button" class="btn" data-delete>删除</button>' : '';
    if (this.main.dataset.record !== record.id || !this.main.querySelector('.result')) {
      this.returnItem = '';
      this.main.innerHTML = '<div data-record-head></div><div data-progress></div><section class="result" aria-label="校稿结果"></section>';
      this.main.dataset.record = record.id;
    }
    const head = this.main.querySelector<HTMLElement>('[data-record-head]')!, progress = this.main.querySelector<HTMLElement>('[data-progress]')!;
    const heading = this.head(displayTitle(record.title), meta, tools), status = statusHtml(record);
    if (head.dataset.html !== heading) { head.innerHTML = heading; head.dataset.html = heading; }
    if (progress.dataset.html !== status) { progress.innerHTML = status; progress.dataset.html = status; }
    updateResult(this.main.querySelector('.result')!, resultHtml(paras, record, this.st.report[record.id] ?? {}, this.st.filter[record.id] ?? 'all', this.st.kind[record.id] ?? 'all', this.editor.state.accepted));
    if (this.returnItem && !this.main.querySelector(`.plist .pitem[data-key="${CSS.escape(this.returnItem)}"]`)) {
      this.returnItem = ''; this.main.querySelector('[data-back-note]')?.remove();
    }
    this.shown = JSON.stringify(record);
  }

  private startRecheck() {
    const record = this.open;
    if (!record || !this.editor || !ENDED.includes(record.status) || !reportsOf(record).length) return;
    if ((this.st.draft || this.st.title || this.st.driveName) && !confirm('已有未发送校稿草稿。用当前修改稿替换它并开始复校？')) return;
    const root = recheckSources(record.title)[0] ?? record.id;
    this.st.recheckOf = root === record.id ? [root] : [root, record.id];
    // A recheck of a recheck keeps its scope; a first recheck starts at 只查文字.
    this.st.textOnly = recheckSources(record.title).length ? scopeOf(record.title) === 'text' : true;
    const used = checksOf(record).filter(isModelId);
    this.st.models = used.length ? used : [MODELS[0].id];
    this.st.source = 'paste'; this.st.driveName = '';
    this.st.draft = this.editor.state.paragraphs.join('\n');
    this.st.title = displayTitle(record.title).replace(/ · 修改稿复校$/, '') + ' · 修改稿复校';
    this.st.titleEdited = true;
    this.persistDraft();
    this.host.go({ view: 'proof', doc: '' }, 'nav');
  }

  private async resend(check: string) {
    const record = this.open!;
    const checks = checksOf(record).filter(c => (!check || c === check) && (isModelId(c) || c === 'manuscript'));
    if (!checks.length) return;
    try {
      await this.store.resend(record.id, Date.now(), checks);
    } catch (error) {
      return this.host.toast(`没发出去：${failed(error)}`);
    }
    this.host.toast('已重新排队，之前的报告都留着');
  }

  private renderKb() {
    const box = this.main.querySelector<HTMLElement>('[data-kb-sync]');
    if (box) box.innerHTML = kbSyncHtml(this.kbState, this.kbRequesting);
  }

  private async pullKb() {
    if (this.kbRequesting || this.kbState.pending || this.kbState.kb?.status === 'syncing') return;
    this.kbRequesting = true;
    this.renderKb();
    try {
      await this.store.requestKbSync(Date.now());
    } catch (error) {
      this.host.toast(`拉取请求没发出去：${failed(error)}`);
    } finally {
      this.kbRequesting = false;
      this.renderKb();
    }
  }

  private selectionKey(textOnly: boolean) { return `${this.host.outlineDraftKey}:proof-models:${textOnly ? 'text' : 'all'}`; }

  private rememberedModels(textOnly: boolean): ModelId[] {
    try {
      const value = JSON.parse(localStorage.getItem(this.selectionKey(textOnly)) ?? 'null');
      if (!Array.isArray(value)) return [MODELS[0].id];
      const active = value.filter(isModelId);
      return active.length || !value.length ? active : [MODELS[0].id];
    } catch { return [MODELS[0].id]; }
  }

  private rememberModels(textOnly: boolean, models: readonly ModelId[]) {
    try { localStorage.setItem(this.selectionKey(textOnly), JSON.stringify(models)); }
    catch { this.host.toast('校稿模型选择未能保存在此浏览器'); }
  }

  private async remove() {
    const record = this.open!;
    const n = reportsOf(record).length;
    if (!confirm(`删除「${displayTitle(record.title)}」？新稿${n ? `和 ${n} 次报告` : ''}会从网站删掉，不能恢复（data 仓库里的文件还在）。`)) return;
    try {
      await this.store.remove(record.id);
    } catch (error) {
      return this.host.toast(`没删掉：${failed(error)}`);
    }
    delete this.st.report[record.id];
    delete this.st.filter[record.id];
    delete this.st.kind[record.id];
    this.host.toast(`已删除「${displayTitle(record.title)}」`);
    this.host.go({ view: 'proof', doc: '' }, 'nav');
  }

  /** Tapping an item (phone list or side note) shows its paragraph and flashes the quote. */
  private locate(card: HTMLElement) {
    const key = card.dataset.key!;
    const mark = [...this.main.querySelectorAll<HTMLElement>('.pv mark[data-keys]')].find(el => (JSON.parse(el.dataset.keys!) as string[]).includes(key));
    const row = card.dataset.at ? this.main.querySelector<HTMLElement>(`.pv .prow[data-at="${card.dataset.at}"]`) : null;
    const target = mark ?? row?.querySelector<HTMLElement>('.ptext');
    if (!target) return;
    if (card.closest('.plist')) {
      this.returnItem = key;
      const bar = document.querySelector<HTMLElement>('.bar')?.offsetHeight ?? 0;
      scrollToY(target.getBoundingClientRect().top + window.scrollY - bar - 24);
      let back = this.main.querySelector<HTMLButtonElement>('[data-back-note]');
      if (!back) { back = Object.assign(document.createElement('button'), { type: 'button', className: 'btn proof-back', textContent: '返回刚才的意见' }); back.dataset.backNote = ''; this.main.append(back); }
    }
    flash(target);
  }

  /** 上一条 / 下一条: brings the shown card with `key` into view; beside the draft it then
   * flashes its quote as a tap would, in the phone list it flashes the card itself. */
  private step(key: string) {
    const card = [...this.main.querySelectorAll<HTMLElement>(`.pitem[data-key="${CSS.escape(key)}"]`)].find(el => el.getClientRects().length);
    if (!card) return;
    jumpTo(card, 'center'); card.focus({ preventScroll: true });
    if (card.closest('.plist')) flash(card); else this.locate(card);
  }

  private onClick(event: MouseEvent) {
    const target = event.target as Element;
    const button = target.closest<HTMLButtonElement>('button');
    if (button?.matches('[data-accept], [data-copy-body], [data-reset-body]')) return;
    const id = this.open?.id ?? '';
    if (button?.matches('[data-drawer]')) return this.host.setDrawer(true);
    if (button?.dataset.source) {
      this.st.source = button.dataset.source as ProofMemo['source'];
      this.persistDraft();
      return this.renderCompose();
    }
    if (button?.matches('[data-recheck]')) return this.startRecheck();
    if (button?.matches('[data-cancel-recheck]')) {
      delete this.st.recheckOf; this.st.textOnly = false; this.st.models = this.rememberedModels(false); this.persistDraft(); return this.renderCompose();
    }
    if (button?.matches('[data-send]')) return void this.send(button);
    if (button?.matches('[data-kb-pull]')) return void this.pullKb();
    if (button?.matches('[data-resend]')) return void this.resend(button.dataset.resend!);
    if (button?.matches('[data-delete]')) return void this.remove();
    if (button?.dataset.filter && this.open) {
      this.st.filter[id] = button.dataset.filter as Filter;
      return this.renderRecord();
    }
    if (button?.dataset.kind && this.open) {
      this.st.kind[id] = button.dataset.kind as KindFilter;
      return this.renderRecord();
    }
    const report = button?.dataset.report && this.open && reportsOf(this.open).find((r) => r.id === button.dataset.report);
    if (report) {
      this.st.report[id] = { ...this.st.report[id], [report.check]: report.id };
      return this.renderRecord();
    }
    if (button?.dataset.go) return this.step(button.dataset.go);
    const card = target.closest<HTMLElement>('.pitem');
    if (card) return this.locate(card);
    if (target.closest('.pedit')) return;
    const mark = target.closest<HTMLElement>('.pv mark[data-key]');
    const key = mark?.dataset.key ?? (button?.matches('[data-back-note]') ? this.returnItem : '');
    const note = key && [...this.main.querySelectorAll<HTMLElement>(`.pitem[data-key="${CSS.escape(key)}"]`)].find(el => el.getClientRects().length);
    if (note) { jumpTo(note, 'center'); note.focus({ preventScroll: true }); flash(note); }
  }

  hide() {
    this.draftVersion++;
    this.st.y = window.scrollY;
    this.visible = false;
  }
  dispose() { this.disposed = true; this.stop(); this.stopKb(); this.editor?.dispose(); }
  label() { return this.open ? displayTitle(this.open.title) : '校稿台'; }
}

const createProof: CreateNovelView = (host) => {
  let panel: ProofPanel | null = null;
  return {
    show(route, ctx) {
      document.title = `校稿台 · ${host.bookTitle} · 小离总周报`;
      panel ??= new ProofPanel(host);
      return panel.show(route, ctx);
    },
    hide: () => panel?.hide(),
    dispose: () => panel?.dispose(),
    label: () => panel?.label() ?? '校稿台',
  };
};

export default createProof;
