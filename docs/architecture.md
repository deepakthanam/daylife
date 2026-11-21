# Architecture

```
 Side panel (React, lazy routes)                 Service worker (background.js)
 Today · Ask · Life · Vault · Insights · Lab      context menus · alarms/notifications
          │                                       capture via activeTab + scripting
          ▼                                                 │ chrome.storage.session
 core/orchestrator ── core/policy (decide) ── ai/engine ────┘
          │                                       │
          │                          ai/firebase-ai  (only module importing firebase/ai)
          │                                       │  Firebase AI Logic hybrid:
          │                                       │  Gemini Nano (Prompt API)  |  Gemini (cloud)
          ▼
 data/repository ── data/crypto (vault) ── data/db (IndexedDB)
          │
 data/sync ──► Firestore users/{uid}/{kind}/{id}  (optional, encrypted for CONFIDENTIAL+)
```

## Source layout

| Path | Responsibility |
|---|---|
| `src/shared` | Zod schemas for records (`types.ts`), settings, capture messages |
| `src/data` | IndexedDB, vault crypto, repository (versioned CRUD, relations, audit), search, sync queue |
| `src/core` | Policy router, deterministic extractors, action registry, orchestrator, privacy ops, demo data |
| `src/ai` | JSON schemas, fenced prompts, Firebase AI Logic wrapper, engine (`runAi`) |
| `src/firebase` | App init, App Check (dev debug provider), Auth, Remote Config |
| `src/integrations` | Gmail (metadata only), Calendar, Tasks with incremental scopes |
| `src/security` | URL risk analysis, scam/PII/injection guards |
| `src/content` | Self-contained functions injected on demand (selection, visible text, product data) |
| `src/background` | Service worker |
| `src/sidepanel` | UI |
| `firebase/` | Firestore/Storage rules + emulator tests |
| `functions/` | `deleteAccount` callable |

## Data classification

Every record has a classification: `PUBLIC`, `PERSONAL`, `CONFIDENTIAL`, `HIGHLY_SENSITIVE`. Defaults come
from the record kind (`DEFAULT_CLASS`); identity, health and financial documents are always
`HIGHLY_SENSITIVE`. `HIGHLY_SENSITIVE` records are sealed with the vault key in IndexedDB — only id, kind,
classification, dates and version stay in clear.

## AI policy router (`core/policy.ts`)

`decide(operation, classifications, context, forcePolicy?)` is deterministic and returns a route
(`local` / `cloud` / `deterministic` / `blocked`) and an SDK `InferenceMode`.

| Policy | Behaviour |
|---|---|
| `LOCAL_ONLY` | `only_on_device`; never cloud. Falls back to deterministic rules if Nano is unavailable. |
| `PREFER_LOCAL` | On-device first; cloud only for `PUBLIC` data (`prefer_on_device`). |
| `CLOUD_ALLOWED` | Cloud allowed; non-public data requires consent. |
| `USER_APPROVAL_REQUIRED` | Cloud only after an explicit per-request consent sheet. |

Invariants: `HIGHLY_SENSITIVE` ⇒ `LOCAL_ONLY`; non-public data never uses `prefer_on_device` (which could
fall back silently); a forced policy can only tighten.

### SDK guard

The Firebase AI Logic SDK falls back to the cloud even in `only_on_device` mode when
`globalThis.LanguageModel` is absent. `ai/firebase-ai.ts` therefore checks for the Prompt API before
every local-only call and rejects (`InferenceSourceViolation`) any local-only result whose
`inferenceSource` is not `on_device`.

### Engine (`ai/engine.ts`)

`runAi`: policy → cache → serialised local call → consent-gated cloud call → deterministic fallback.
Each result carries a transparency record (route, policy, `inferenceSource`, model, prompt version) shown
in the UI and written to the audit log. Model output is schema-validated (structured output on both
backends); model-proposed actions go through `core/actions.ts`, and consequential ones need confirmation.

## Sync

Per-kind Firestore collections. `CONFIDENTIAL`+ records are uploaded as `enc` (AES-GCM, AAD `uid:id`) only.
Operations are idempotent (`id@version:action`), retried with jittered backoff, and versions are monotonic
(enforced by rules); version conflicts surface as a conflict state for the user to resolve.
