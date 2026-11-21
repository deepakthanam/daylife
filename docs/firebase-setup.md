# Firebase setup

Cloud features (cloud inference, sign-in, sync, Remote Config) need a Firebase project. Without one,
Day In Life runs local-only.

## 1. Create / attach the project

Open the [Firebase console](https://console.firebase.google.com), **Create a project → Add Firebase to Google
Cloud project** (or create a new one). Accepting the Firebase terms must be done here once; the CLI/API
returns "The caller does not have permission" until it is.

## 2. Run the setup script (Cloud Shell)

Upload `scripts/cloudshell-setup.sh` to [Cloud Shell](https://shell.cloud.google.com) and run:

```bash
PROJECT_ID=<your-project-id> FIRESTORE_LOCATION=nam5 bash cloudshell-setup.sh
```

It enables the required APIs, registers a Firebase Web App, creates the Firestore `(default)` database,
registers an App Check **debug token**, and prints a `.env.development.local`. It is safe to re-run.

## 3. Console-only steps

1. **AI Logic** → *Get started* → **Gemini Developer API**. Firebase stores the Gemini key server-side;
   never put a Gemini API key in the extension.
2. **Authentication** → *Get started* → **Google** → Enable.
3. **Chrome-extension OAuth client** → see [google-oauth-setup.md](google-oauth-setup.md).
4. Optional: **App Check → APIs → Firebase AI Logic → Enforce** once cloud calls work with the debug token.

## 4. Deploy Security Rules

```bash
npx firebase-tools login
npx firebase-tools deploy --only firestore:rules,firestore:indexes --project <your-project-id>
```

Storage rules (`--only storage`) can be deployed once a default bucket exists. New default buckets require
the Blaze plan; Storage is only used for optional encrypted document sync.

## 5. Cloud Functions (optional, Blaze)

`functions/` contains `deleteAccount` (App Check enforced, replay-protected, rate-limited):

```bash
npx firebase-tools deploy --only functions --project <your-project-id>
```

## App Check and production builds

App Check has no attestation provider for `chrome-extension://` origins, and the reCAPTCHA providers need
remote scripts that the MV3 CSP forbids. Therefore:

- **Development builds** use a registered debug token from `.env.development.local` (git-ignored).
- **Production builds** refuse to build with a debug token and keep cloud AI and sync **disabled**.

See [security.md](security.md#app-check-in-production).

## Remote Config (optional)

Keys read by the extension (all validated, with safe defaults): `cloud_model`, `feature_news_research`,
`feature_product_research`, `feature_cloud_chat`, `max_local_input_chars`.
