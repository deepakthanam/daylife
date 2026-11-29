# Engineering handover

Status as of 2026-11-21 (verified on the earlier project `fbailogic26vrt-3030`). Current Firebase project: `dayinlife-ai` (moved 2026-11-29).

## Verified in the real extension (dev build, Chrome 158)

| Capability | Evidence |
|---|---|
| Cloud inference via Firebase AI Logic | Hybrid AI lab, `only_in_cloud` → SDK `inferenceSource=in_cloud`, schema-valid JSON, App Check enforced (debug token) |
| On-device inference via Firebase AI Logic | Hybrid AI lab, `only_on_device` → SDK `inferenceSource=on_device`, schema-valid JSON (~11 s first run) |
| User-initiated model download | *Enable offline AI* → Gemini Nano installed (no automatic download) |
| Google sign-in | `chrome.identity.getAuthToken` → `signInWithCredential` (firebase/auth/web-extension) |
| Firestore sync | Records appear under `users/{uid}/…`; rules deployed |
| Build / tests | `tsc` clean, 58/58 unit tests, initial load ≈ 94 KB gzip |

## Not yet verified

- `prefer_on_device` run in the lab (expected `on_device` now that Nano is installed).
- Encrypted upload of CONFIDENTIAL records (`enc` only) end-to-end, and pull on a second device.
- Gmail / Calendar / Tasks incremental-scope connections.
- Firestore/Storage rules emulator tests (`npm run test:rules`; needs Java 11+ and firebase-tools).
- Storage bucket + Storage rules, `deleteAccount` Cloud Function (both need the Blaze plan).
- Full UI walkthrough of every Life module with demo data.

## Known limitations

- **App Check in production:** no attestation provider exists for `chrome-extension://`; release builds keep
  cloud AI and sync disabled. See [security.md](security.md#app-check-in-production).
- **Gemini Nano install needs disk space:** Chrome requires 20 GiB free on the profile volume to install
  (diagnose at `chrome://on-device-internals` after enabling debug pages at `chrome://chrome-urls`).
- Chrome 158 exposes no flags for Gemini Nano; eligibility is decided by Chrome.

## Fixes made during verification

- Sync now backfills records that existed before sync was enabled (`enqueueExisting`), defers encrypted
  uploads until the vault is unlocked, and surfaces the Firestore error code in Settings.
- Navigating away from Ask crashed the panel: an expression-bodied `useEffect` returned the value of
  `scrollIntoView()`, which newer Chrome makes a Promise. Effects now use block bodies; a route-level
  error boundary shows any future screen error instead of blanking the panel.
- `scripts/cloudshell-setup.sh` reports API errors instead of looping on non-JSON responses.

## Local secrets (never commit)

`.env.development.local` (contains the App Check debug token), `extension-key.pem` (fixes the extension ID
`mjcidhlinbbafmhniajaakjffkpnhmak`). Both are git-ignored. Two Firebase web apps exist in the project; the one
in use has App ID ending `…26843e` — the other ("DAYLIFE") can be deleted.
