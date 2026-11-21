# Privacy

Day In Life is local-first. By default everything stays in the browser profile (IndexedDB +
`chrome.storage`). Cloud features are optional and off until configured and enabled.

## What goes where

| Data | Default location | Leaves the device when |
|---|---|---|
| Records (tasks, bills, documents…) | IndexedDB | Cloud sync is enabled by the user; `CONFIDENTIAL`+ is encrypted client-side first |
| `HIGHLY_SENSITIVE` records | IndexedDB, sealed with the vault key | Only as ciphertext, and only if sync is enabled for them |
| AI prompts on private data | Gemini Nano on-device | Never for `HIGHLY_SENSITIVE`; for other non-public data only after explicit consent |
| AI prompts on public data (e.g. product research) | Cloud allowed | Cloud AI is enabled in Settings |
| Page content | Read only when the user clicks a capture action | Same AI rules as above |
| Gmail | Metadata only (sender, subject, date), bounded | Only after the user connects Gmail |
| OAuth tokens | Chrome identity cache | Sent only to Google APIs; never to an AI model |
| Audit log | IndexedDB | Never |

## User controls (Settings → Privacy Centre)

- Toggle cloud AI and cloud sync; per-record sync override.
- See the AI transparency record (where each answer ran and why).
- Export all data as JSON.
- Delete a category, remove demo data, wipe all local data.
- Disconnect Google services (tokens revoked).
- Delete the cloud account and all cloud data (Cloud Function `deleteAccount`).

## Demo data

Demo records are clearly marked `demo` and can be removed in one click. No invented figures are shown as
real user data.

A hosted privacy policy template is in `hosting/privacy.html`.
