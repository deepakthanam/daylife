/**
 * Day In Life Cloud Functions. Deliberately small: the client is offline-first and does its own AI policy
 * enforcement; the backend handles only operations that must be privileged.
 *
 * Every callable: requires Firebase Auth, enforces App Check (and consumes limited-use tokens for replay
 * protection), validates input, rate-limits per user, never logs payloads, returns controlled errors.
 */
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { logger } from 'firebase-functions';
import { createHash } from 'node:crypto';

initializeApp();

const anon = (uid: string) => createHash('sha256').update(uid).digest('hex').slice(0, 12);

function requireAuth(req: CallableRequest): string {
  if (!req.auth?.uid) throw new HttpsError('unauthenticated', 'Sign in required.');
  return req.auth.uid;
}

/** Fixed-window rate limit stored server-side (clients cannot read or write rateLimits/*). */
async function rateLimit(uid: string, key: string, max: number, windowSec: number): Promise<void> {
  const db = getFirestore();
  const ref = db.doc(`rateLimits/${uid}_${key}`);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const now = Timestamp.now();
    const start = snap.exists ? (snap.get('windowStart') as Timestamp) : now;
    const count = snap.exists ? (snap.get('count') as number) : 0;
    const expired = now.seconds - start.seconds > windowSec;
    if (!expired && count >= max) throw new HttpsError('resource-exhausted', 'Too many requests. Try again later.');
    tx.set(ref, { windowStart: expired ? now : start, count: expired ? 1 : count + 1, updatedAt: FieldValue.serverTimestamp() });
  });
}

/**
 * Permanently deletes the caller's cloud data (Firestore users/{uid}/**, Storage users/{uid}/**) and Auth account.
 * Input: { confirm: "DELETE" }. Nothing else is accepted (no mass assignment).
 */
export const deleteAccount = onCall(
  { enforceAppCheck: true, consumeAppCheckToken: true, region: 'us-central1', memory: '256MiB', timeoutSeconds: 120, maxInstances: 5 },
  async (req) => {
    const uid = requireAuth(req);
    const body = req.data as unknown;
    if (!body || typeof body !== 'object' || Object.keys(body).length !== 1 || (body as { confirm?: unknown }).confirm !== 'DELETE') {
      throw new HttpsError('invalid-argument', 'Expected { confirm: "DELETE" }.');
    }
    if (JSON.stringify(body).length > 100) throw new HttpsError('invalid-argument', 'Request too large.');
    await rateLimit(uid, 'deleteAccount', 3, 3600);

    try {
      const db = getFirestore();
      await db.recursiveDelete(db.doc(`users/${uid}`));
      await getStorage().bucket().deleteFiles({ prefix: `users/${uid}/` });
      await db.doc(`rateLimits/${uid}_deleteAccount`).delete();
      await getAuth().deleteUser(uid);
      logger.info('account deleted', { user: anon(uid) }); // no payloads, no raw uid
      return { ok: true };
    } catch (e) {
      logger.error('account deletion failed', { user: anon(uid), code: (e as { code?: string }).code ?? 'unknown' });
      throw new HttpsError('internal', 'Deletion failed. Please retry; partial data will be removed on retry.');
    }
  },
);
