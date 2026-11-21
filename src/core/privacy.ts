/** Privacy Centre operations: export, selective deletion, full local wipe, account deletion. */
import { dbAll, dbClear } from '../data/db';
import { audit, deleteRecord, listRecords, isLocked, allRelations, listAudit } from '../data/repository';
import { lockVault, vault } from '../data/crypto';
import type { RecordKind } from '../shared/types';
import { cloudConfigured, getFirebase } from '../firebase/app';
import { currentUser, signOutUser } from '../firebase/auth';

/**
 * Exports the user's data as JSON. Unlocked records are exported in clear (the user is downloading their own
 * data); sealed records are exported as ciphertext when the vault is locked, and the export says so.
 */
export async function exportData(): Promise<Blob> {
  const records = await listRecords(undefined, 100_000);
  const sealedRows = vault.isUnlocked() ? [] : (await dbAll<{ id: string; sealed?: unknown }>('records')).filter((r) => r.sealed);
  const payload = {
    format: 'daylife-export',
    version: 1,
    exportedAt: new Date().toISOString(),
    note: vault.isUnlocked()
      ? 'All records included in readable form.'
      : `${sealedRows.length} vault record(s) are included encrypted because the vault was locked. Unlock the vault before exporting to include them in readable form.`,
    records: records.filter((r) => !isLocked(r)),
    sealedRecords: sealedRows,
    relations: await allRelations(),
    privacyLog: await listAudit(1000),
  };
  await audit('data.export', { records: payload.records.length, sealed: sealedRows.length });
  return new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
}

export async function deleteCategory(kind: RecordKind): Promise<number> {
  const recs = await listRecords(kind, 100_000);
  for (const r of recs) await deleteRecord(r.id);
  await audit('data.delete', { kind, count: recs.length });
  return recs.length;
}

export async function deleteDemoData(): Promise<number> {
  const recs = (await listRecords(undefined, 100_000)).filter((r) => !isLocked(r) && r.demo);
  for (const r of recs) await deleteRecord(r.id);
  return recs.length;
}

/** Removes every local Day In Life record, key material, cache and log on this device. */
export async function wipeLocal(): Promise<void> {
  lockVault();
  for (const s of ['records', 'relations', 'audit', 'syncQueue', 'blobs', 'meta', 'aiCache'] as const) await dbClear(s);
  await chrome.storage.local.clear();
  await chrome.storage.session.clear();
  await chrome.alarms.clearAll();
}

/**
 * Deletes cloud data and the Firebase account via the `deleteAccount` callable (enforces Auth + App Check,
 * recursively deletes users/{uid} and Storage users/{uid}/), then wipes local data.
 */
export async function deleteAccount(): Promise<void> {
  if (cloudConfigured && (await currentUser())) {
    const [{ app }, fn] = await Promise.all([getFirebase(), import('firebase/functions')]);
    await fn.httpsCallable(fn.getFunctions(app), 'deleteAccount', { limitedUseAppCheckTokens: true })({ confirm: 'DELETE' });
    await signOutUser();
  }
  await wipeLocal();
}
