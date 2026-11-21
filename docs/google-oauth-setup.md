# Google OAuth setup

Day In Life signs in with `chrome.identity.getAuthToken` and passes the access token to Firebase Auth
(`GoogleAuthProvider.credential(null, token)` → `signInWithCredential`, from `firebase/auth/web-extension`).
Gmail, Calendar and Tasks scopes are requested **incrementally**, only when the user connects that service.
OAuth tokens are never placed in AI prompts.

## 1. Fix the extension ID

A Chrome-extension OAuth client is bound to one extension ID, so the unpacked extension needs a stable ID:

```bash
node scripts/gen-extension-key.mjs
```

This writes the private key to `extension-key.pem` (git-ignored — keep it safe) and prints
`VITE_EXTENSION_PUBLIC_KEY=...` and the extension ID. Put the public key in `.env.development.local`.

## 2. Consent screen

[Google Auth Platform](https://console.cloud.google.com/auth/overview) → *Get started*:

- App name: **Day In Life**, support email: yours, audience: **External**, contact email: yours.
- **Audience → Test users**: add the accounts that will sign in (Testing mode).
- **Data access**: `openid`, `email`, `profile`, and for integrations
  `gmail.readonly`, `calendar.events` / `calendar.readonly`, `tasks` / `tasks.readonly`.

## 3. Client

**Clients → Create client → Chrome extension**, Item ID = the extension ID from step 1. Copy the client ID
into `VITE_GOOGLE_OAUTH_CLIENT_ID`. A Chrome-extension client has no secret.

## 4. Firebase Auth

Enable the **Google** provider. Optionally add `chrome-extension://<extension-id>` to Authentication →
Settings → Authorized domains.

## 5. Rebuild

`npm run build:dev`, then remove and re-load `dist/` so Chrome uses the new ID. The manifest's
`oauth2.client_id` and `key` are written at build time only when these variables are set.
