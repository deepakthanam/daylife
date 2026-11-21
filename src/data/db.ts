/**
 * Minimal promise wrapper around IndexedDB. No dependency, bounded API.
 * IndexedDB is NOT encrypted by Chrome beyond OS-level disk protections; records that
 * need confidentiality are encrypted by the application before they reach this layer.
 */
export const DB_NAME = 'daylife';
export const DB_VERSION = 1;

export type StoreName = 'records' | 'relations' | 'audit' | 'syncQueue' | 'blobs' | 'meta' | 'aiCache';

let dbPromise: Promise<IDBDatabase> | null = null;

export function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      const records = db.createObjectStore('records', { keyPath: 'id' });
      records.createIndex('kind', 'kind');
      records.createIndex('dueAt', 'dueAt');
      records.createIndex('updatedAt', 'updatedAt');
      const rel = db.createObjectStore('relations', { keyPath: 'id' });
      rel.createIndex('from', 'from');
      rel.createIndex('to', 'to');
      const audit = db.createObjectStore('audit', { keyPath: 'id' });
      audit.createIndex('at', 'at');
      const q = db.createObjectStore('syncQueue', { keyPath: 'opId' });
      q.createIndex('status', 'status');
      db.createObjectStore('blobs', { keyPath: 'id' });
      db.createObjectStore('meta', { keyPath: 'key' });
      const cache = db.createObjectStore('aiCache', { keyPath: 'key' });
      cache.createIndex('at', 'at');
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('IndexedDB upgrade blocked by another Day In Life view'));
  });
  return dbPromise;
}

function wrap<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function store(name: StoreName, mode: IDBTransactionMode): Promise<IDBObjectStore> {
  const db = await openDb();
  return db.transaction(name, mode).objectStore(name);
}

export async function dbGet<T>(name: StoreName, key: IDBValidKey): Promise<T | undefined> {
  return wrap((await store(name, 'readonly')).get(key)) as Promise<T | undefined>;
}
export async function dbPut<T>(name: StoreName, value: T): Promise<void> {
  await wrap((await store(name, 'readwrite')).put(value));
}
export async function dbDelete(name: StoreName, key: IDBValidKey): Promise<void> {
  await wrap((await store(name, 'readwrite')).delete(key));
}
export async function dbAll<T>(name: StoreName, limit?: number): Promise<T[]> {
  return wrap((await store(name, 'readonly')).getAll(undefined, limit)) as Promise<T[]>;
}
export async function dbByIndex<T>(name: StoreName, index: string, query: IDBValidKey | IDBKeyRange, limit?: number): Promise<T[]> {
  return wrap((await store(name, 'readonly')).index(index).getAll(query, limit)) as Promise<T[]>;
}
export async function dbClear(name: StoreName): Promise<void> {
  await wrap((await store(name, 'readwrite')).clear());
}
/** Keeps the newest `keep` entries of a store ordered by an index (bounded caches / logs). */
export async function dbTrim(name: StoreName, index: string, keep: number): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(name, 'readwrite');
  const idx = tx.objectStore(name).index(index);
  const total = await wrap(idx.count());
  let toDelete = total - keep;
  if (toDelete <= 0) return;
  await new Promise<void>((resolve, reject) => {
    const cur = idx.openCursor(); // ascending: oldest first
    cur.onsuccess = () => {
      const c = cur.result;
      if (!c || toDelete <= 0) return resolve();
      c.delete();
      toDelete--;
      c.continue();
    };
    cur.onerror = () => reject(cur.error);
  });
}

/** Test-only: drop the cached connection. */
export function _resetDbForTests(): void {
  dbPromise = null;
}
