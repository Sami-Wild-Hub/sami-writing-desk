// Read records in memory plus the edits still on their way to RTDB.
// Reads and writes: households/<householdId>/libraryRead, localStorage library-read-pending:<uid>:<id>.
import { goOffline, goOnline, ref, set, update, type Database } from 'firebase/database';
import { DISCARDED, SCORES, type ReadRecord } from './schema.ts';
import { formatScores, parseScores, type Scores } from './scores.ts';

/** null clears a field. */
export type ReadFields = { [K in keyof ReadRecord]?: ReadRecord[K] | null };
export type SaveState = 'saving' | 'saved' | 'failed';

/** `whole` writes the entire record (null removes it); otherwise only the listed fields are written. */
interface Change { whole: boolean; fields: ReadFields | null }
/** `typing` is set while the write waits for a pause; after that the timer guards the confirmation. */
interface Pending { change: Change; state: SaveState; typing: boolean; timer: number }

const ACK_LIMIT = 6000;

const filled = (fields: ReadFields) =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value != null)) as unknown as ReadRecord;

const merge = (before: Change | undefined, next: Change): Change => (next.whole || !before
  ? next
  : { whole: before.whole, fields: { ...before.fields, ...next.fields } });

export class ReadStore {
  readonly records = new Map<string, ReadRecord>();
  /** Deleted recommendations, by record id. */
  readonly discarded = new Map<string, ReadRecord>();
  private readonly scores = new Map<string, ReadRecord>();
  /** Called whenever the save state of a record changes. */
  onState: (id: string, state: SaveState) => void = () => {};
  private readonly pending = new Map<string, Pending>();
  private readonly prefix: string;

  constructor(private readonly database: Database, private readonly path: string, uid: string, raw: unknown) {
    this.prefix = `library-read-pending:${uid}:`;
    for (const [id, record] of Object.entries((raw ?? {}) as Record<string, ReadRecord | null>)) {
      if (record?.title) this.shelfOf(id).set(id, record);
    }
    for (const [id, change] of this.kept()) {
      this.apply(id, change);
      this.pending.set(id, { change, state: 'saving', typing: false, timer: 0 });
      this.send(id);
    }
    document.addEventListener('visibilitychange', this.onHide);
  }

  private shelfOf(id: string) {
    if (id.startsWith(DISCARDED)) return this.discarded;
    return id.startsWith(SCORES) ? this.scores : this.records;
  }

  create(id: string, record: ReadRecord) { this.change(id, { whole: true, fields: record }); }

  /** Her sub-scores of the book go with it. */
  remove(id: string) {
    this.change(id, { whole: true, fields: null });
    if (this.scores.has(SCORES + id)) this.change(SCORES + id, { whole: true, fields: null });
  }

  /** Her own sub-scores of a read book. */
  readonly scoresOf = (id: string): Scores => parseScores(this.scores.get(SCORES + id)?.review);

  setScores(id: string, scores: Scores) {
    const { title, author } = this.records.get(id)!;
    const fields = Object.keys(scores).length ? { title, author, review: formatScores(scores) } : null;
    this.change(SCORES + id, { whole: true, fields });
  }

  /** Typing passes a delay, so a review is written when it pauses, not on every key. */
  edit(id: string, fields: ReadFields, delay = 0) {
    const record = this.records.get(id);
    if (!record) return;
    // The names go along so the text still lands if the record was removed on another device.
    const { title, author, rec } = record;
    this.change(id, { whole: false, fields: { title, author, ...(rec ? { rec } : {}), ...fields } }, delay);
  }

  /** Writes an edit that is still waiting out its typing delay. */
  flush(id: string) {
    if (this.pending.get(id)?.typing) this.send(id);
  }

  /** Titles of the records whose last edit has not reached the database. */
  unsaved(): string[] {
    return [...new Set([...this.pending].filter(([, entry]) => entry.state === 'failed')
      .map(([id, entry]) => this.shelfOf(id).get(id)?.title ?? this.records.get(id.replace(SCORES, ''))?.title ?? entry.change.fields?.title ?? '移出已读的书'))];
  }

  /** Sends the failed edits again; they count as unsaved until the database confirms them. */
  retry() {
    goOffline(this.database);
    goOnline(this.database);
    for (const [id, entry] of this.pending) if (entry.state === 'failed') this.send(id);
  }

  dispose() {
    this.flushAll();
    this.onState = () => {};
    document.removeEventListener('visibilitychange', this.onHide);
    this.pending.forEach((entry) => clearTimeout(entry.timer));
  }

  private readonly onHide = () => { if (document.hidden) this.flushAll(); };

  private flushAll() { this.pending.forEach((_, id) => this.flush(id)); }

  private change(id: string, next: Change, delay = 0) {
    const before = this.pending.get(id);
    clearTimeout(before?.timer);
    const change = merge(before?.change, next);
    const entry: Pending = { change, state: before?.state ?? 'saving', typing: delay > 0, timer: 0 };
    this.pending.set(id, entry);
    this.apply(id, next);
    try { localStorage.setItem(this.prefix + id, JSON.stringify(change)); } catch { /* the edit is still held in memory */ }
    if (delay) entry.timer = window.setTimeout(() => this.send(id), delay);
    else this.send(id);
    this.onState(id, entry.state);
  }

  private apply(id: string, { whole, fields }: Change) {
    const shelf = this.shelfOf(id);
    if (fields) shelf.set(id, filled({ ...(whole ? {} : shelf.get(id)), ...fields }));
    else shelf.delete(id);
  }

  private send(id: string) {
    const entry = this.pending.get(id)!;
    const { whole, fields } = entry.change;
    const settle = (state: SaveState) => {
      // A newer edit has its own entry and reports for itself.
      if (this.pending.get(id) !== entry) return;
      clearTimeout(entry.timer);
      entry.state = state;
      if (state === 'saved') {
        this.pending.delete(id);
        try { localStorage.removeItem(this.prefix + id); } catch { /* storage is off, nothing was kept */ }
      }
      this.onState(id, state);
    };
    clearTimeout(entry.timer);
    entry.typing = false;
    const target = ref(this.database, `${this.path}/${id}`);
    const write = whole ? set(target, fields && filled(fields)) : update(target, fields!);
    write.then(() => settle('saved'), () => settle('failed'));
    // Without a connection the SDK keeps the write queued and never rejects it.
    if (navigator.onLine) entry.timer = window.setTimeout(() => settle('failed'), ACK_LIMIT);
    else settle('failed');
  }

  private kept(): [string, Change][] {
    try {
      return Object.keys(localStorage).filter((key) => key.startsWith(this.prefix))
        .map((key) => [key.slice(this.prefix.length), JSON.parse(localStorage.getItem(key)!) as Change]);
    } catch { return []; }
  }
}
