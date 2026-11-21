/**
 * Firebase Authentication for MV3 using `firebase/auth/web-extension`.
 *
 * Google sign-in uses chrome.identity.getAuthToken (identity scopes only) and exchanges the Google
 * access token for a Firebase session with signInWithCredential - which the web-extension build
 * supports directly, so no offscreen document / popup is needed. Workspace API scopes (Gmail,
 * Calendar, Tasks) are requested separately and incrementally in integrations/google.ts.
 * Tokens are never logged, persisted by Day In Life, sent to models, or exposed to content scripts.
 */
import type { User } from 'firebase/auth/web-extension';
import { getFirebase, cloudConfigured } from './app';

const IDENTITY_SCOPES = ['openid', 'email', 'profile'];
let authPromise: Promise<import('firebase/auth/web-extension').Auth> | null = null;

export const oauthConfigured = () => typeof chrome !== 'undefined' && Boolean(chrome.runtime?.getManifest?.().oauth2?.client_id);

async function auth() {
  authPromise ??= (async () => {
    const [{ app }, { getAuth }] = await Promise.all([getFirebase(), import('firebase/auth/web-extension')]);
    return getAuth(app);
  })();
  return authPromise;
}

export async function currentUser(): Promise<User | null> {
  if (!cloudConfigured) return null;
  const a = await auth();
  await a.authStateReady();
  return a.currentUser;
}

export async function onUser(fn: (u: User | null) => void): Promise<() => void> {
  if (!cloudConfigured) {
    fn(null);
    return () => undefined;
  }
  const { onAuthStateChanged } = await import('firebase/auth/web-extension');
  return onAuthStateChanged(await auth(), fn);
}

export async function signInWithGoogle(): Promise<User> {
  if (!cloudConfigured) throw new Error('Firebase is not configured. See docs/firebase-setup.md.');
  if (!oauthConfigured()) throw new Error('Google OAuth client ID is missing. See docs/google-oauth-setup.md.');
  const { token } = await chrome.identity.getAuthToken({ interactive: true, scopes: IDENTITY_SCOPES });
  if (!token) throw new Error('Google sign-in was cancelled');
  const { GoogleAuthProvider, signInWithCredential } = await import('firebase/auth/web-extension');
  const cred = await signInWithCredential(await auth(), GoogleAuthProvider.credential(null, token));
  return cred.user;
}

export async function signOutUser(): Promise<void> {
  if (!cloudConfigured) return;
  const { signOut } = await import('firebase/auth/web-extension');
  await signOut(await auth());
  try {
    const { token } = await chrome.identity.getAuthToken({ interactive: false, scopes: IDENTITY_SCOPES });
    if (token) await chrome.identity.removeCachedAuthToken({ token });
  } catch {
    /* not signed in to Chrome identity: nothing cached */
  }
}

export async function idToken(): Promise<string | null> {
  const u = await currentUser();
  return u ? u.getIdToken() : null;
}
