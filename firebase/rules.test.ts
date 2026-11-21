/**
 * Security rules tests (Firestore + Storage) against the Firebase Emulator Suite.
 * Run: npm run test:rules   (requires firebase-tools and Java 11+)
 */
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, deleteDoc } from 'firebase/firestore';
import { ref, uploadBytes } from 'firebase/storage';

let env: RulesTestEnvironment;
const ID = 'task_0123456789';
const enc = { v: 1, iv: 'AAAAAAAAAAAAAAAA', ct: 'ciphertext==' };
const plainTask = (version = 1) => ({
  kind: 'task', classification: 'PERSONAL', schemaVersion: 1, version, updatedAt: '2026-11-21T10:00:00.000Z', deleted: false,
  data: { id: ID, kind: 'task', title: 'Buy milk', version },
});

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'daylife-rules-test',
    firestore: { rules: readFileSync('firebase/firestore.rules', 'utf8') },
    storage: { rules: readFileSync('firebase/storage.rules', 'utf8') },
  });
});
afterAll(async () => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
});

describe('Firestore ownership', () => {
  it('lets a user write and read their own records', async () => {
    const db = env.authenticatedContext('alice').firestore();
    await assertSucceeds(setDoc(doc(db, `users/alice/tasks/${ID}`), plainTask()));
    await assertSucceeds(getDoc(doc(db, `users/alice/tasks/${ID}`)));
  });
  it('denies cross-user reads and writes', async () => {
    await env.withSecurityRulesDisabled(async (c) => setDoc(doc(c.firestore(), `users/alice/tasks/${ID}`), plainTask()));
    const bob = env.authenticatedContext('bob').firestore();
    await assertFails(getDoc(doc(bob, `users/alice/tasks/${ID}`)));
    await assertFails(setDoc(doc(bob, `users/alice/tasks/${ID}`), plainTask(2)));
    await assertFails(deleteDoc(doc(bob, `users/alice/tasks/${ID}`)));
  });
  it('denies unauthenticated access', async () => {
    const anon = env.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(anon, `users/alice/tasks/${ID}`)));
    await assertFails(setDoc(doc(anon, `users/alice/tasks/${ID}`), plainTask()));
  });
  it('denies unknown collections and top-level paths', async () => {
    const db = env.authenticatedContext('alice').firestore();
    await assertFails(setDoc(doc(db, `users/alice/secrets/${ID}`), plainTask()));
    await assertFails(setDoc(doc(db, `rateLimits/alice_x`), { count: 0 }));
    await assertFails(getDoc(doc(db, `rateLimits/alice_x`)));
  });
});

describe('Firestore validation', () => {
  const db = () => env.authenticatedContext('alice').firestore();
  it('rejects plaintext for CONFIDENTIAL / HIGHLY_SENSITIVE records', async () => {
    const leak = { ...plainTask(), kind: 'bill', classification: 'CONFIDENTIAL', data: { id: 'bill_0123456789', kind: 'bill' } };
    await assertFails(setDoc(doc(db(), 'users/alice/bills/bill_0123456789'), leak));
    const ok = { kind: 'bill', classification: 'CONFIDENTIAL', schemaVersion: 1, version: 1, updatedAt: '2026-11-21T10:00:00Z', deleted: false, enc };
    await assertSucceeds(setDoc(doc(db(), 'users/alice/bills/bill_0123456789'), ok));
  });
  it('rejects mass assignment, wrong kinds, bad types and oversized ids', async () => {
    await assertFails(setDoc(doc(db(), `users/alice/tasks/${ID}`), { ...plainTask(), isAdmin: true }));
    await assertFails(setDoc(doc(db(), `users/alice/bills/${ID}`), plainTask()));
    await assertFails(setDoc(doc(db(), `users/alice/tasks/${ID}`), { ...plainTask(), version: '1' }));
    await assertFails(setDoc(doc(db(), `users/alice/tasks/${'x'.repeat(80)}`), plainTask()));
    await assertFails(setDoc(doc(db(), `users/alice/tasks/${ID}`), { ...plainTask(), data: { id: 'other_id_123', kind: 'task' } }));
  });
  it('enforces monotonic versions (no silent overwrite of newer data)', async () => {
    await assertSucceeds(setDoc(doc(db(), `users/alice/tasks/${ID}`), plainTask(3)));
    await assertFails(setDoc(doc(db(), `users/alice/tasks/${ID}`), plainTask(2)));
    await assertFails(setDoc(doc(db(), `users/alice/tasks/${ID}`), plainTask(3)));
    await assertSucceeds(setDoc(doc(db(), `users/alice/tasks/${ID}`), plainTask(4)));
  });
});

describe('Storage', () => {
  it('allows owners to upload bounded encrypted blobs only', async () => {
    const st = env.authenticatedContext('alice').storage();
    await assertSucceeds(uploadBytes(ref(st, 'users/alice/files/blob_123456789'), new Uint8Array([1, 2, 3]), { contentType: 'application/octet-stream' }));
    await assertFails(uploadBytes(ref(st, 'users/alice/files/blob_abcdefghi'), new Uint8Array([1]), { contentType: 'text/html' }));
    const bob = env.authenticatedContext('bob').storage();
    await assertFails(uploadBytes(ref(bob, 'users/alice/files/blob_bob123456'), new Uint8Array([1]), { contentType: 'application/octet-stream' }));
  });
});
