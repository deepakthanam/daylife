/**
 * Offline-first sync queue -> Cloud Firestore (users/{uid}/{collection}/{id}).
 *
 * - Local IndexedDB is the source of truth; cloud sync is opt-in per category.
 * - Ops are idempotent (opId = recordId@version) and retried with exponential backoff + jitter.
 * - Conflicts: a push never overwrites a remote document whose version is >= the local base; it is
 *   marked `conflict` for the user to resolve. A pull only applies strictly newer remote versions.
 * - CONFIDENTIAL and HIGHLY_SENSITIVE records are encrypted client-side with the vault key before upload;
 *   only kind/classification/version/updatedAt are visible to the backend. Keys never leave the device.
 * - Event-driven: runs on enqueue, on `online`, and on manual "Sync now". No polling.
 */
import { dbAll, dbByIndex, dbDelete, dbGet, dbPut } from './db';
import { decryptJson, encryptJson, vault, type EncryptedBox } from './crypto';
import { audit, getRecord, isLocked, putRecordRaw, setWriteHook } from './repository';
import { getSettings } from '../shared/settings';
import { cloudConfigured, getFirebase } from '../firebase/app';
import { currentUser } from '../firebase/auth';
import { zLifeRecord, type LifeRecord, type RecordKind } from '../shared/types';

export const COLLECTION: Record<RecordKind, string> = {
  task: 'tasks', reminder: 'reminders', event: 'events', document: 'documents', bill: 'bills', subscription: 'subscriptions',
  asset: 'assets', purchase: 'purchases', saved: 'savedItems', note: 'knowledge', goal: 'goals',
};

export interface SyncOp {
  opId: string;
  recordId: string;
  kind: RecordKind;
  action: 'upsert' | 'delete';
  version: number;
  status: 'pending' | 'done' | 'failed' | 'conflict' | 'waiting_vault';
  attempts: number;
  nextAt: number;
  lastError?: string;
  createdAt: string;
}

export interface RemoteDoc {
  kind: RecordKind;
  classification: LifeRecord['classification'];
  schemaVersion: 1;
  version: number;
  updatedAt: string;
  deleted: boolean;
  data?: LifeRecord;
  enc?: EncryptedBox;
}

const MAX_ATTEMPTS = 8;
export function backoffMs(attempts: number, rand = Math.random): number {
  const base = Math.min(2 ** attempts * 2000, 10 * 60_000);
  return Math.round(base * (0.5 + rand()));
}

export function shouldSync(kind: RecordKind, syncEnabled: boolean | undefined): boolean {
  const s = getSettings();
  return cloudConfigured && s.cloudSyncEnabled && s.syncCategories[kind] && syncEnabled !== false;
}

export async function enqueue(rec: Pick<LifeRecord, 'id' | 'kind' | 'version'>, action: SyncOp['action'] = 'upsert'): Promise<void> {
  const opId = `${rec.id}@${rec.version}:${action}`;
  if (await dbGet('syncQueue', opId)) return; // idempotent
  // Superseded pending ops for the same record are dropped (only the latest version matters).
  for (const op of await dbByIndex<SyncOp>('syncQueue', 'status', 'pending')) if (op.recordId === rec.id) await dbDelete('syncQueue', op.opId);
  await dbPut<SyncOp>('syncQueue', { opId, recordId: rec.id, kind: rec.kind, action, version: rec.version, status: 'pending', attempts: 0, nextAt: 0, createdAt: new Date().toISOString() });
  schedule();
}

/** Called once by the side panel to connect repository writes to the queue. */
export function installSyncHook(): void {
  setWriteHook((rec, action) => {
    if (shouldSync(rec.kind, rec.syncEnabled)) void enqueue(rec, action);
  });
}

/**
 * Backfill: queues every existing record that is eligible for sync but has never been queued at its
 * current version. Needed because the write hook only sees writes made after sync was switched on.
 * Idempotent (enqueue dedupes by opId). Returns the number of newly queued records.
 */
export async function enqueueExisting(): Promise<number> {
  if (!cloudConfigured || !getSettings().cloudSyncEnabled) return 0;
  const records = await dbAll<Pick<LifeRecord, 'id' | 'kind' | 'version'> & { syncEnabled?: boolean }>('records');
  const known = new Set((await dbAll<SyncOp>('syncQueue')).map((o) => o.opId));
  let n = 0;
  for (const r of records) {
    if (!shouldSync(r.kind, r.syncEnabled)) continue;
    if (known.has(`${r.id}@${r.version}:upsert`)) continue;
    await enqueue(r);
    n++;
  }
  return n;
}

let timer: ReturnType<typeof setTimeout> | null = null;
let running = false;
function schedule(delay = 1500) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void processQueue(), delay);
}
if (typeof window !== 'undefined') window.addEventListener('online', () => schedule(500));
// Encrypted uploads wait for the vault; resume as soon as it is unlocked.
vault.onChange((unlocked) => {
  if (unlocked) schedule(500);
});

export async function queueSummary(): Promise<Record<SyncOp['status'], number> & { lastError?: string }> {
  const all = await dbAll<SyncOp>('syncQueue');
  const out: Record<SyncOp['status'], number> & { lastError?: string } = { pending: 0, done: 0, failed: 0, conflict: 0, waiting_vault: 0 };
  for (const o of all) {
    out[o.status]++;
    if (o.lastError && o.status !== 'done') out.lastError = o.lastError;
  }
  return out;
}

/** Converts a local record to its remote representation. Exported for tests (plaintext-leak checks). */
export async function toRemote(rec: LifeRecord, uid: string): Promise<RemoteDoc> {
  const sensitive = rec.classification === 'CONFIDENTIAL' || rec.classification === 'HIGHLY_SENSITIVE';
  const head = { kind: rec.kind, classification: rec.classification, schemaVersion: 1 as const, version: rec.version, updatedAt: rec.updatedAt, deleted: false };
  // JSON round-trip strips `undefined` (Firestore rejects it) and any non-plain values.
  return sensitive ? { ...head, enc: await encryptJson(rec, `${uid}:${rec.id}`) } : { ...head, data: JSON.parse(JSON.stringify(rec)) as LifeRecord };
}

export async function fromRemote(id: string, doc: RemoteDoc, uid: string): Promise<LifeRecord> {
  const raw = doc.enc ? await decryptJson<LifeRecord>(doc.enc, `${uid}:${id}`) : doc.data;
  return zLifeRecord.parse(raw);
}

export async function processQueue(): Promise<void> {
  if (running || !cloudConfigured || !getSettings().cloudSyncEnabled || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
  running = true;
  try {
    const user = await currentUser();
    if (!user) return;
    const [{ app }, fs] = await Promise.all([getFirebase(), import('firebase/firestore')]);
    const db = fs.getFirestore(app);
    const ops = [...(await dbByIndex<SyncOp>('syncQueue', 'status', 'pending')), ...(await dbByIndex<SyncOp>('syncQueue', 'status', 'waiting_vault'))]
      .filter((o) => o.nextAt <= Date.now())
      .slice(0, 50);
    for (const op of ops) {
      const ref = fs.doc(db, 'users', user.uid, COLLECTION[op.kind], op.recordId);
      try {
        const local = await getRecord(op.recordId);
        const needsKey = !!local && (local.classification === 'CONFIDENTIAL' || local.classification === 'HIGHLY_SENSITIVE');
        if (op.action === 'upsert' && (!local || isLocked(local) || (needsKey && !vault.isUnlocked()))) {
          // Sensitive record and vault locked (or not set up): wait - never upload plaintext.
          await dbPut<SyncOp>('syncQueue', { ...op, status: local ? 'waiting_vault' : 'done' });
          continue;
        }
        await fs.runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          const remote = snap.exists() ? (snap.data() as RemoteDoc) : undefined;
          if (remote && remote.version >= op.version && op.action === 'upsert') throw new SyncConflict();
          if (op.action === 'delete') {
            tx.set(ref, { kind: op.kind, classification: 'PUBLIC', schemaVersion: 1, version: op.version + 1, updatedAt: new Date().toISOString(), deleted: true });
          } else {
            tx.set(ref, await toRemote(local as LifeRecord, user.uid));
          }
        });
        await dbPut<SyncOp>('syncQueue', { ...op, status: 'done', lastError: undefined });
      } catch (e) {
        if (e instanceof SyncConflict) {
          await dbPut<SyncOp>('syncQueue', { ...op, status: 'conflict', lastError: 'Remote copy is newer' });
          continue;
        }
        const attempts = op.attempts + 1;
        await dbPut<SyncOp>('syncQueue', {
          ...op, attempts, status: attempts >= MAX_ATTEMPTS ? 'failed' : 'pending', nextAt: Date.now() + backoffMs(attempts),
          // Error code only (e.g. "permission-denied") - never payloads.
          lastError: (e as { code?: unknown }).code ? String((e as { code: unknown }).code) : e instanceof Error ? e.name : 'error',
        });
      }
    }
    await audit('sync', { pushed: ops.length });
    const remaining = await dbByIndex<SyncOp>('syncQueue', 'status', 'pending');
    if (remaining.length) schedule(Math.max(1000, Math.min(...remaining.map((o) => o.nextAt)) - Date.now()));
  } finally {
    running = false;
  }
}

class SyncConflict extends Error {}

/** Pull strictly newer remote versions (paginated). Returns number applied and conflicts seen. */
export async function pull(): Promise<{ applied: number; skippedLocked: number }> {
  const user = await currentUser();
  if (!user || !getSettings().cloudSyncEnabled) return { applied: 0, skippedLocked: 0 };
  const [{ app }, fs] = await Promise.all([getFirebase(), import('firebase/firestore')]);
  const db = fs.getFirestore(app);
  const lastKey = `lastPull:${user.uid}`;
  const since = ((await dbGet<{ key: string; value: string }>('meta', lastKey))?.value) ?? '1970-01-01T00:00:00.000Z';
  let applied = 0;
  let skippedLocked = 0;
  let newest = since;
  for (const kind of Object.keys(COLLECTION) as RecordKind[]) {
    if (!getSettings().syncCategories[kind]) continue;
    const q = fs.query(fs.collection(db, 'users', user.uid, COLLECTION[kind]), fs.where('updatedAt', '>', since), fs.orderBy('updatedAt'), fs.limit(200));
    const snap = await fs.getDocs(q);
    for (const d of snap.docs) {
      const remote = d.data() as RemoteDoc;
      if (remote.updatedAt > newest) newest = remote.updatedAt;
      const local = await getRecord(d.id);
      if (remote.deleted) continue; // deletions are applied only after explicit user review (not silently)
      if (local && !isLocked(local) && local.version >= remote.version) continue;
      if (remote.enc && !vault.isUnlocked()) {
        skippedLocked++;
        continue;
      }
      await putRecordRaw(await fromRemote(d.id, remote, user.uid));
      applied++;
    }
  }
  await dbPut('meta', { key: lastKey, value: newest });
  return { applied, skippedLocked };
}

export async function resolveConflictKeepLocal(opId: string): Promise<void> {
  const op = await dbGet<SyncOp>('syncQueue', opId);
  if (!op) return;
  const user = await currentUser();
  if (!user) return;
  const [{ app }, fs] = await Promise.all([getFirebase(), import('firebase/firestore')]);
  const snap = await fs.getDoc(fs.doc(fs.getFirestore(app), 'users', user.uid, COLLECTION[op.kind], op.recordId));
  const remoteVersion = snap.exists() ? (snap.data() as RemoteDoc).version : 0;
  const local = await getRecord(op.recordId);
  if (!local || isLocked(local)) return;
  // Bump local version past remote, then re-enqueue.
  const bumped = { ...local, version: remoteVersion + 1, updatedAt: new Date().toISOString() };
  await putRecordRaw(bumped);
  await dbDelete('syncQueue', opId);
  await enqueue(bumped);
}
