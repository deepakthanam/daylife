/**
 * Firebase initialisation (lazy). Nothing here runs until a feature needs Firebase.
 *
 * App Check:
 *  - development builds: debug provider. The SDK prints a debug token to the side-panel console
 *    the first time; register it in the Firebase console. A fixed token may come from a git-ignored
 *    `.env.development.local`. The production build refuses to compile if a debug token is set.
 *  - production builds: there is no first-party App Check attestation provider for chrome-extension://
 *    origins (reCAPTCHA cannot load remote script under MV3 CSP). See docs/security.md. Until a
 *    production attestation path is deployed, cloud features report "App Check unavailable" and stay off.
 */
import type { FirebaseApp } from 'firebase/app';
import type { AppCheck } from 'firebase/app-check';

const env = import.meta.env;

export const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  projectId: env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined,
  appId: env.VITE_FIREBASE_APP_ID as string | undefined,
};

/** A real Firebase project is configured. */
export const firebaseConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId);
export const isDevBuild = env.MODE === 'development';
/** Production attestation for chrome-extension:// is not implemented (see docs/security.md), so only dev builds have App Check. */
export const appCheckAvailable = firebaseConfigured && isDevBuild;
/** Cloud services (AI, Firestore, Functions) may be called. */
export const cloudConfigured = firebaseConfigured && appCheckAvailable;

let appPromise: Promise<{ app: FirebaseApp; appCheck: AppCheck | null }> | null = null;

/**
 * Returns the Firebase app. Without a configured project, an app with inert placeholder identifiers is
 * created solely so the Firebase AI Logic SDK can run ON-DEVICE inference (its constructor requires
 * apiKey/projectId). The policy router never permits cloud calls in that state.
 */
export function getFirebase(): Promise<{ app: FirebaseApp; appCheck: AppCheck | null }> {
  appPromise ??= (async () => {
    const { initializeApp } = await import('firebase/app');
    if (!firebaseConfigured) {
      const app = initializeApp({ apiKey: 'local-only', projectId: 'local-only', appId: 'local-only' }, 'daylife-local');
      return { app, appCheck: null };
    }
    const app = initializeApp(firebaseConfig as Required<typeof firebaseConfig>);
    const appCheck = await initAppCheck(app);
    return { app, appCheck };
  })();
  return appPromise;
}

async function initAppCheck(app: FirebaseApp): Promise<AppCheck | null> {
  const { initializeAppCheck, CustomProvider } = await import('firebase/app-check');
  if (isDevBuild) {
    const g = globalThis as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean };
    g.FIREBASE_APPCHECK_DEBUG_TOKEN = (env.VITE_APPCHECK_DEBUG_TOKEN as string | undefined) || true;
    // In debug mode the SDK exchanges the debug token; this provider is never asked for a token.
    const provider = new CustomProvider({
      getToken: () => Promise.reject(new Error('Debug App Check provider: no attestation in dev builds')),
    });
    return initializeAppCheck(app, { provider, isTokenAutoRefreshEnabled: true });
  }
  // Release builds: no attestation provider available yet -> no App Check -> cloud stays disabled.
  return null;
}
