# Local development

## Requirements

- Node.js 22+ and npm
- Chrome 139+ (manifest `minimum_chrome_version`). On-device AI needs a Chrome build that exposes the
  Prompt API (`LanguageModel`) and hardware that supports Gemini Nano.
- Optional: Java 11+ and `firebase-tools` for the Security Rules emulator tests.

## Commands

| Command | What it does |
|---|---|
| `npm run build:dev` | Development build to `dist/` (App Check debug provider allowed) |
| `npm run build` | Typecheck + production build (fails if `VITE_APPCHECK_DEBUG_TOKEN` is set) |
| `npm run dev` | Vite watch build |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Unit tests (Vitest, fake-indexeddb, chrome stub) |
| `npm run test:rules` | Firestore/Storage rules tests in the emulator |
| `npm run build:analyze` | Gzip size report: initial load vs lazy chunks |

## Configuration

Copy `.env.example` to `.env.development.local` (git-ignored) and fill it in — or run
`scripts/cloudshell-setup.sh` in Google Cloud Shell, which prints the values. Empty config = local-only mode.

Never put real values in `.env.example`; it is committed.

## Loading the extension

1. `npm run build:dev`
2. `chrome://extensions` → Developer mode → **Load unpacked** → select `dist/`
3. Click the Day In Life toolbar icon or press **Alt+Shift+D** to open the side panel.

After each rebuild click the reload icon on the extension card. If you set `VITE_EXTENSION_PUBLIC_KEY`,
the extension ID is fixed (see [google-oauth-setup.md](google-oauth-setup.md)); if you change the key,
remove and re-load the extension.

## Testing hybrid inference

Open the **Hybrid AI lab** (flask icon in the side-panel header, or Settings → On-device AI → Set up/Test):

1. The environment table shows whether the Prompt API exists and the model availability
   (`unavailable` / `downloadable` / `downloading` / `available`).
2. **Enable offline AI** starts the Gemini Nano download (multi-GB, managed by Chrome) and shows progress.
3. **On-device only**, **Cloud only** and **Prefer on-device** run the same prompt through the Firebase AI
   Logic SDK and display the SDK's raw `inferenceSource`.

The unit tests in `src/tests/engine.test.ts` use a **mocked** SDK and test routing only — they are not
evidence of real inference. Real inference is verified only in the AI Lab.

## Debugging

- Side panel: right-click inside the panel → Inspect.
- Service worker: `chrome://extensions` → Day In Life → "service worker" link.
- On-device model status: `chrome://on-device-internals`.
