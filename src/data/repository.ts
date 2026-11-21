/**
 * Personal Context Engine storage: records, Life Graph relations, encrypted blobs and audit log.
 * HIGHLY_SENSITIVE records are sealed (AES-GCM) at rest; only id/kind/classification/dates stay
 * in clear so reminders and ordering still work while the vault is locked.
 */
import { dbAll, dbByIndex, dbDelete, dbGet, dbPut, dbTrim } from './db';
import { decryptBytes, decryptJson, encryptBytes, encryptJson, newId, vault, type EncryptedBox } from './crypto';
import {
  DEFAULT_CLASS, HIGHLY_SENSITIVE_DOC_CATEGORIES, SCHEMA_VERSION, zLifeRecord, zRelation,
  type AuditEvent, type DataClass, type DataOf, type LifeRecord, type RecordKind, type Relation, type Source,
} from '../shared/types';

interface SealedRow {
  id: string;
  kind: RecordKind;
  classification: DataClass;
  createdAt: string;
  updatedAt: string;
  version: number;
  dueAt?: string;
  demo?: boolean;
  syncEnabled?: boolean;
  sealed: EncryptedBox;
}
type StoredRow = LifeRecord | SealedRow;

export interface LockedRecord {
  id: string;
  kind: RecordKind;
  classification: DataClass;
  dueAt?: string;
  updatedAt: string;
  locked: true;
}
export type ListedRecord = LifeRecord | LockedRecord;
export const isLocked = (r: ListedRecord): r is LockedRecord => 'locked' in r;

const isSealed = (r: StoredRow): r is SealedRow => 'sealed' in r;

/** Effective classification: kind default, raised for sensitive document categories. Never lowered below default. */
export function classify(kind: RecordKind, data: unknown, requested?: DataClass): DataClass {
  const order: DataClass[] = ['PUBLIC', 'PERSONAL', 'CONFIDENTIAL', 'HIGHLY_SENSITIVE'];
  let c = DEFAULT_CLASS[kind];
  if (kind === 'document' && data && typeof data === 'object' && 'category' in data) {
    if (HIGHLY_SENSITIVE_DOC_CATEGORIES.has(String((data as { category: string }).category))) c = 'HIGHLY_SENSITIVE';
  }
  if (requested && order.indexOf(requested) > order.indexOf(c)) c = requested;
  return c;
}

// ---------- change notification (panel <-> service worker) ----------
type Listener = (ids: string[]) => void;
const listeners = new Set<Listener>();
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('daylife-data') : null;
channel?.addEventListener('message', (e: MessageEvent<{ ids: string[] }>) => {
  for (const l of listeners) l(e.data.ids);
});
function changed(ids: string[]) {
  for (const l of listeners) l(ids);
  channel?.postMessage({ ids });
}
export function onRecordsChanged(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Write hook (set by the sync module) so repository does not import sync (avoids a cycle). */
type WriteHook = (rec: Pick<LifeRecord, 'id' | 'kind' | 'version' | 'syncEnabled'>, action: 'upsert' | 'delete') => void;
let writeHook: WriteHook | null = null;
export function setWriteHook(fn: WriteHook | null) {
  writeHook = fn;
}

// ---------- records ----------
export interface NewRecord<K extends RecordKind> {
  kind: K;
  title: string;
  data: DataOf<K>;
  source?: Source;
  provenance?: LifeRecord['provenance'];
  classification?: DataClass;
  tags?: string[];
  dueAt?: string;
  demo?: boolean;
  syncEnabled?: boolean;
  id?: string;
}

export async function createRecord<K extends RecordKind>(input: NewRecord<K>): Promise<LifeRecord> {
  const now = new Date().toISOString();
  const rec = zLifeRecord.parse({
    id: input.id ?? newId(input.kind.slice(0, 3) + '_'),
    kind: input.kind,
    title: input.title.trim().slice(0, 300) || 'Untitled',
    classification: classify(input.kind, input.data, input.classification),
    createdAt: now,
    updatedAt: now,
    version: 1,
    schemaVersion: SCHEMA_VERSION,
    source: input.source ?? { type: 'manual' },
    provenance: input.provenance ?? { by: 'user' },
    tags: input.tags ?? [],
    dueAt: input.dueAt ?? deriveDueAt(input.kind, input.data),
    demo: input.demo,
    syncEnabled: input.syncEnabled,
    data: input.data,
  });
  await writeRow(rec);
  await audit('record.create', { kind: rec.kind, classification: rec.classification, source: rec.source.type });
  writeHook?.(rec, 'upsert');
  changed([rec.id]);
  return rec;
}

export async function updateRecord(rec: LifeRecord, patch: Partial<Pick<LifeRecord, 'title' | 'tags' | 'dueAt' | 'syncEnabled'>> & { data?: Partial<LifeRecord['data']> }): Promise<LifeRecord> {
  const current = await getRecord(rec.id);
  if (!current) throw new Error('Record no longer exists');
  if ('locked' in current) throw new Error('Unlock the vault to edit this record');
  if (current.version !== rec.version) throw new ConflictError(rec.id);
  const merged = zLifeRecord.parse({
    ...current,
    ...patch,
    data: { ...current.data, ...(patch.data ?? {}) },
    updatedAt: new Date().toISOString(),
    version: current.version + 1,
  });
  if (patch.dueAt === undefined) merged.dueAt = deriveDueAt(merged.kind, merged.data) ?? merged.dueAt;
  merged.classification = classify(merged.kind, merged.data, current.classification);
  await writeRow(merged);
  await audit('record.update', { kind: merged.kind });
  writeHook?.(merged, 'upsert');
  changed([merged.id]);
  return merged;
}

export class ConflictError extends Error {
  constructor(id: string) {
    super(`Record ${id} was changed elsewhere. Reload before saving.`);
    this.name = 'ConflictError';
  }
}

async function writeRow(rec: LifeRecord): Promise<void> {
  if (rec.classification === 'HIGHLY_SENSITIVE') {
    const sealed: SealedRow = {
      id: rec.id, kind: rec.kind, classification: rec.classification, createdAt: rec.createdAt,
      updatedAt: rec.updatedAt, version: rec.version, dueAt: rec.dueAt, demo: rec.demo,
      syncEnabled: rec.syncEnabled, sealed: await encryptJson(rec, rec.id),
    };
    await dbPut('records', sealed);
  } else {
    await dbPut('records', rec);
  }
}

/** Writes a record exactly as given (used by sync to apply a remote version). */
export async function putRecordRaw(rec: LifeRecord): Promise<void> {
  await writeRow(zLifeRecord.parse(rec));
  changed([rec.id]);
}

async function readRow(row: StoredRow): Promise<ListedRecord> {
  if (!isSealed(row)) return row;
  if (!vault.isUnlocked()) {
    return { id: row.id, kind: row.kind, classification: row.classification, dueAt: row.dueAt, updatedAt: row.updatedAt, locked: true };
  }
  return zLifeRecord.parse(await decryptJson<LifeRecord>(row.sealed, row.id));
}

export async function getRecord(id: string): Promise<ListedRecord | undefined> {
  const row = await dbGet<StoredRow>('records', id);
  return row ? readRow(row) : undefined;
}

export async function listRecords(kind?: RecordKind, limit = 500): Promise<ListedRecord[]> {
  const rows = kind ? await dbByIndex<StoredRow>('records', 'kind', kind, limit) : await dbAll<StoredRow>('records', limit);
  const out: ListedRecord[] = [];
  for (const r of rows) {
    try {
      out.push(await readRow(r));
    } catch {
      // Corrupt/undecryptable row: surface as locked rather than crashing the dashboard.
      out.push({ id: r.id, kind: r.kind, classification: r.classification, updatedAt: r.updatedAt, locked: true });
    }
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function listUnlocked<K extends RecordKind>(kind: K): Promise<Extract<LifeRecord, { kind: K }>[]> {
  return (await listRecords(kind)).filter((r): r is Extract<LifeRecord, { kind: K }> => !isLocked(r));
}

export async function deleteRecord(id: string): Promise<void> {
  const rec = await getRecord(id);
  if (rec && !isLocked(rec) && rec.kind === 'document' && rec.data.file) await dbDelete('blobs', rec.data.file.blobId);
  await dbDelete('records', id);
  for (const rel of await relationsOf(id)) await dbDelete('relations', rel.id);
  await audit('record.delete', { kind: rec?.kind ?? 'unknown' });
  if (rec) writeHook?.({ id, kind: rec.kind, version: isLocked(rec) ? 0 : rec.version, syncEnabled: isLocked(rec) ? undefined : rec.syncEnabled }, 'delete');
  changed([id]);
}

export function deriveDueAt(kind: RecordKind, data: unknown): string | undefined {
  const d = data as Record<string, unknown>;
  const pick = (k: string) => (typeof d?.[k] === 'string' ? (d[k] as string) : undefined);
  switch (kind) {
    case 'reminder': return pick('remindAt');
    case 'event': return pick('startAt');
    case 'bill': return pick('dueDate');
    case 'subscription': return pick('nextRenewal');
    case 'document': return pick('expiryDate');
    case 'asset': return [pick('warrantyUntil'), pick('insuranceUntil'), pick('nextServiceDue')].filter(Boolean).sort()[0];
    default: return undefined;
  }
}

// ---------- Life Graph ----------
export async function link(from: string, to: string, type: Relation['type']): Promise<Relation> {
  const rel = zRelation.parse({ id: `${from}>${type}>${to}`, from, to, type, createdAt: new Date().toISOString() });
  await dbPut('relations', rel);
  changed([from, to]);
  return rel;
}
export async function relationsOf(id: string): Promise<Relation[]> {
  const [a, b] = await Promise.all([dbByIndex<Relation>('relations', 'from', id), dbByIndex<Relation>('relations', 'to', id)]);
  return [...a, ...b];
}
export async function allRelations(): Promise<Relation[]> {
  return dbAll<Relation>('relations');
}

// ---------- Encrypted file blobs ----------
const MAX_BLOB_BYTES = 15 * 1024 * 1024;
export async function saveEncryptedBlob(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  if (bytes.byteLength > MAX_BLOB_BYTES) throw new Error('File is larger than 15 MB');
  const id = newId('blob_');
  await dbPut('blobs', { id, box: await encryptBytes(bytes, id) });
  return id;
}
export async function readEncryptedBlob(id: string): Promise<Uint8Array> {
  const row = await dbGet<{ id: string; box: EncryptedBox }>('blobs', id);
  if (!row) throw new Error('File not found');
  return decryptBytes(row.box, id);
}

// ---------- Privacy activity log ----------
const AUDIT_LIMIT = 1000;
let auditWrites = 0;
export async function audit(type: AuditEvent['type'], detail: AuditEvent['detail'] = {}): Promise<void> {
  const ev: AuditEvent = { id: `${Date.now().toString(36)}_${newId().slice(0, 8)}`, at: new Date().toISOString(), type, detail };
  await dbPut('audit', ev);
  if (++auditWrites % 50 === 0) await dbTrim('audit', 'at', AUDIT_LIMIT);
}
export async function listAudit(limit = 200): Promise<AuditEvent[]> {
  return (await dbAll<AuditEvent>('audit')).sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
}
