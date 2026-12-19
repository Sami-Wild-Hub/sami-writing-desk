// Store source-specific requests, requeue their saved checks, and follow watcher reports live.
// Reads: households/<id>/proofdesk/<slug> (RTDB, records by id, live)
// Writes: households/<id>/proofdesk/<slug>/<id> (RTDB, {id,title,createdAt,updatedAt,source,draft|driveName,status,checks})
import { child, onValue, remove, set, update, type DatabaseReference } from 'firebase/database';
import { CHECKS, type Check } from './task.ts';
import type { ModelId } from './models.ts';

export type Status = 'queued' | 'sending' | 'sent' | 'done' | 'failed';
export const ENDED: readonly Status[] = ['done', 'failed'];

export interface KbSyncStatus {
  status?: 'syncing' | 'ok' | 'failed';
  chapter?: number | null;
  updatedAt?: number;
  error?: string;
}

export interface KbSyncState {
  kb: KbSyncStatus | null;
  pending: boolean;
}

/** One step the watcher runs: the Drive fetch or a check. Only `status: queued` is the page's. */
export interface Step {
  status: Status;
  /** Which send this is, from 1; each send writes its own report. */
  attempt?: number;
  /** ChatGPT conversation link (open). */
  chat?: string;
  /** Luna run id (fetch, manuscript). */
  job?: string;
  /** Why it failed. */
  error?: string;
  /** Why it is waiting in the queue (e.g. quota exhausted). */
  waiting?: string;
  /** When the status last changed (ms). */
  at?: number;
}
export interface ProofReport {
  id: string;
  check: Check;
  attempt: number;
  createdAt: number;
  /** The reply file exactly as received. */
  report: string;
  /** JSON string of the ParsedReport; absent when the reply could not be read. */
  parsed?: string;
  /** Where the reply is in the data repo. */
  path?: string;
}
export interface ProofRecord {
  id: string; title: string; createdAt: number; updatedAt: number;
  source: 'paste' | 'drive';
  /** Legacy: true on old records that skipped Tag 文字. New records store false; the scope is in the title. */
  skipProse?: boolean;
  /** The draft: pasted, or fetched from Drive by the watcher. */
  draft?: string;
  /** Chapter or file name to fetch from Drive. */
  driveName?: string;
  status: Status;
  error?: string;
  fetch?: Step;
  checks: Record<string, Step>;
  reports?: Record<string, ProofReport>;
}

/** A time-ordered, path-safe id: 20261121-153012-1a2b (UTC). */
export function newId(now: number) {
  const iso = new Date(now).toISOString();
  return `${iso.slice(0, 10).replaceAll('-', '')}-${iso.slice(11, 19).replaceAll(':', '')}-${crypto.randomUUID().slice(0, 4)}`;
}

/** Reports oldest first, optionally of one check. */
export const reportsOf = (record: ProofRecord, check?: Check) => Object.values(record.reports ?? {})
  .filter((r) => !check || r.check === check)
  .sort((a, b) => a.createdAt - b.createdAt);

export const checksOf = (record: ProofRecord): Check[] => [
  ...CHECKS,
  ...Object.keys(record.checks).filter((check) => !CHECKS.includes(check as ModelId)),
].filter((check): check is Check => !!record.checks[check]);

/** Paste requests queue open only; Drive requests queue both checks. */
export function queuedRecord(fields: Pick<ProofRecord, 'id' | 'title' | 'createdAt' | 'source' | 'draft' | 'driveName' | 'skipProse'>, checks: readonly Check[]): ProofRecord {
  if (!checks.length) throw new Error('至少选择一个校稿模型');
  const record: ProofRecord = { ...fields, updatedAt: fields.createdAt, status: 'queued', checks: Object.fromEntries(checks.map((check) => [check, { status: 'queued' }])) };
  if (record.source === 'paste') delete record.driveName; else delete record.draft;
  return record;
}

export function proofStore(householdRef: (path: string) => DatabaseReference, slug: string) {
  const book = householdRef(`proofdesk/${slug}`);
  const kbRef = householdRef('proofdesk/_kb');
  const kbSyncRef = householdRef('proofdesk/kb-sync');
  return {
    /** Calls `next` with every version of the book's records; returns the unsubscribe. */
    watch(next: (records: ProofRecord[]) => void, fail: (error: Error) => void) {
      return onValue(book, (snap) => {
        const value = snap.val() as Record<string, ProofRecord> | null;
        next(Object.values(value ?? {}).sort((a, b) => b.createdAt - a.createdAt));
      }, fail);
    },
    watchKb(next: (state: KbSyncState) => void, fail: (error: Error) => void) {
      let kb: KbSyncStatus | null = null;
      let pending = false;
      const emit = () => next({ kb, pending });
      const stopKb = onValue(kbRef, (snap) => {
        kb = snap.val() as KbSyncStatus | null;
        emit();
      }, fail);
      const stopReq = onValue(kbSyncRef, (snap) => {
        const value = snap.val() as Record<string, ProofRecord> | null;
        pending = Object.values(value ?? {}).some((r) => r && !ENDED.includes(r.status));
        emit();
      }, fail);
      return () => { stopKb(); stopReq(); };
    },
    requestKbSync(now: number) {
      const id = newId(now);
      return set(child(kbSyncRef, id), {
        id, title: '拉取 KB', createdAt: now, updatedAt: now, source: 'paste', draft: 'kb-sync',
        status: 'queued', checks: { sync: { status: 'queued' } },
      });
    },
    create: (record: ProofRecord) => set(child(book, record.id), record),
    /** Sends the given saved checks again; the watcher picks them up. */
    resend: (id: string, now: number, checks: readonly Check[]) => update(child(book, id), {
      status: 'queued', updatedAt: now, ...Object.fromEntries(checks.map((c) => [`checks/${c}/status`, 'queued'])),
    }),
    remove: (id: string) => remove(child(book, id)),
  };
}
export type ProofStore = ReturnType<typeof proofStore>;
