# Day In Life — The AI Life Companion

**Your life. Organised. Intelligent. Protected.**

Day In Life is a Manifest V3 Chrome extension (side panel) that organises tasks, reminders, bills, documents,
assets, purchases and saved knowledge — and uses **Firebase AI Logic hybrid inference** to run Gemini Nano
on-device when it can, and Gemini in the cloud only when policy and the user allow it.

Every AI answer shows where it ran (`inferenceSource`: `on_device` / `in_cloud`, or "rules" for the
deterministic fallback). Private data never silently falls back to the cloud.

## Highlights

- **Hybrid AI with a deterministic policy router** — `LOCAL_ONLY`, `PREFER_LOCAL`, `CLOUD_ALLOWED`,
  `USER_APPROVAL_REQUIRED`. `HIGHLY_SENSITIVE` data is always local-only. See [docs/architecture.md](docs/architecture.md).
- **On-device model only on request** — Gemini Nano is downloaded only after the user clicks
  *Enable offline AI* (with progress). It is never downloaded automatically.
- **Encrypted vault** — AES-GCM, PBKDF2-SHA256 (600k) key wrapping, recovery code, idle auto-lock.
- **User-initiated page access only** — `activeTab` + on-demand scripting; no host permissions; sign-in,
  payment and banking pages are never read.
- **Safety checks** — link/scam analysis, PII detection and redaction, prompt-injection fencing.
- **Optional cloud** — Firebase Auth, Firestore sync (confidential records end-to-end encrypted), Remote Config,
  incremental Google OAuth for Gmail (metadata only), Calendar and Tasks.
- **Privacy Centre** — export, per-category delete, demo-data reset, local wipe, account deletion.
- **Small** — initial side-panel load ≈ 94 KB gzip; Firebase SDKs are lazy-loaded.

## Quick start

```bash
npm install
npm test               # unit tests (Vitest)
npm run build:dev      # development build -> dist/
```

Load `dist/` at `chrome://extensions` → Developer mode → **Load unpacked**. Without any configuration the
extension runs fully local (on-device AI + deterministic rules); cloud features show as "not configured".

To enable cloud features see [docs/firebase-setup.md](docs/firebase-setup.md) and
[docs/google-oauth-setup.md](docs/google-oauth-setup.md).

## Documentation

| Doc | Contents |
|---|---|
| [docs/local-development.md](docs/local-development.md) | Build, test, load, debug |
| [docs/firebase-setup.md](docs/firebase-setup.md) | Firebase project, AI Logic, App Check, rules |
| [docs/google-oauth-setup.md](docs/google-oauth-setup.md) | Chrome-extension OAuth client, stable extension ID |
| [docs/architecture.md](docs/architecture.md) | Modules, AI policy router, data model, sync |
| [docs/security.md](docs/security.md) | Threat model, controls, known limitations |
| [docs/privacy.md](docs/privacy.md) | What data goes where |
| [docs/demo-script.md](docs/demo-script.md) | Three-minute demo |
| [docs/handover.md](docs/handover.md) | What is verified, what is not, known limitations |

## Licence

Apache License 2.0 — see [LICENSE](LICENSE).
