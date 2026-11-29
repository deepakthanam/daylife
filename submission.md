# Devpost submission — Day In Life

> Copy each section into the matching Devpost field. Replace the two `TODO` links before submitting.

--- 

## Project name
Day In Life

## Elevator pitch (tagline, max 200 characters)
A private AI life companion for Chrome. It runs Gemini Nano on your device through Firebase AI Logic, and
uses the cloud only when it must.

## Links
- **Demo video (YouTube, public):** TODO — paste the YouTube link
- **Source code (public, Apache-2.0):** https://github.com/deepakthanam/daylife
- **Platform:** Web — Chrome extension (Manifest V3, side panel)

---

## Inspiration
Adult life runs on scattered admin: bills in one inbox, a passport in a drawer, warranties lost in old
emails, scam texts arriving every week, and a hundred open shopping tabs. AI assistants could help, but most
of them send everything — including your passport and medical letters — to a server.

We wanted an assistant that understands your life **without taking your life off your device**. Chrome now
ships Gemini Nano, and Firebase AI Logic can route a request either to it or to cloud Gemini. That made a
privacy-first design possible: **local by default, cloud only when the task needs the live web, and never for
your most sensitive data.**

## What it does
Day In Life is a Chrome side-panel extension that organises everyday life and answers questions about it.

**Hybrid AI you can see**
- Runs **Gemini Nano on-device** through **Firebase AI Logic** hybrid inference, with cloud Gemini only when
  needed.
- Three modes: on-device only, cloud only, and prefer on-device. Every answer shows **where it actually ran**,
  using the SDK's own `inferenceSource`, not our guess.
- A private request is **never silently sent to the cloud**: if Gemini Nano isn't available, the request is
  refused.

**Your life, organised**
- **Today:** a briefing of what's due, plus an AI summary.
- **Ask:** questions in plain English ("Which bills do I need to pay in the next two weeks?"), answered from
  your own records, with sources and a "How this was processed" panel.
- **Life modules:** My Day (tasks, reminders, events, goals), Finance (bills, subscriptions, spending
  insights), Shopping (compare products, find the best price), Assets (warranties, insurance, car service),
  Knowledge & News (reading list, research) and Health records.
- **Save from any page:** right-click → Save to Day In Life (article, product, selection, link and more).

**Private and secure by design**
- **Encrypted vault:** documents are encrypted on the device with AES-GCM. The key lives only in memory, and
  the vault auto-locks.
- **Data classification:** identity, health and financial records are *highly sensitive* and only ever
  processed on-device.
- **Safe Browsing tools:** scam-message checks, suspicious-link analysis (finds the real destination, `@`
  tricks, fake subdomains) and a personal-data redactor.
- Never reads sign-in, payment or banking pages, and never buys anything or sends email on your behalf.

**Live prices with Google Search**
- "Find the best price" uses cloud Gemini with **Google Search grounding**. Only the product name is sent,
  and personal details are blocked before the request.
- **Purchase** buttons link only to verified search sources. A link is never taken from model-written text.

**Firebase backbone**
- **Firebase Authentication** (Google sign-in).
- **Cloud Firestore** sync. Confidential records are encrypted before upload, so Firestore stores only
  ciphertext.
- **App Check** is enforced on Firebase AI Logic for every AI call.

## How we built it
- **Extension:** Chrome Manifest V3, side panel, React 18, strict TypeScript, built with Vite.
- **AI:** `firebase/ai` (Firebase AI Logic) `getGenerativeModel` with the `prefer_on_device`,
  `only_on_device` and `only_in_cloud` inference modes. On-device runs use Chrome's built-in Gemini Nano
  (Prompt API) through the SDK, and cloud runs use Gemini through the Gemini Developer API backend.
- **Structured output:** JSON schemas are enforced on-device (`responseConstraint`) and in the cloud
  (`responseJsonSchema`), then validated with Zod before any result is used.
- **Policy engine:** every AI request is classified (public, personal, confidential, highly sensitive) and
  routed by policy: LOCAL_ONLY, PREFER_LOCAL, CLOUD_ALLOWED or USER_APPROVAL_REQUIRED. A transparency bar
  records what ran where.
- **Security:** an AES-GCM vault using the Web Crypto API with a passphrase-derived key and a recovery code;
  a strict Content Security Policy with no `eval`; and model output treated as data, never code.
- **Firebase:** Authentication, Cloud Firestore with per-user security rules, App Check and Firebase AI
  Logic.
- **Quality:** 63 unit tests (Vitest), covering policy routing, the SDK safety guard, guards, PII
  detection and offer parsing.

## Challenges we ran into
- **A silent cloud fallback.** When Chrome has no Prompt API, the SDK creates no on-device adapter and sends
  even `ONLY_ON_DEVICE` requests to the cloud. We added our own guard that checks for the Prompt API first and
  **discards any local-only response that doesn't report `on_device`**.
- **Getting Gemini Nano installed.** Chrome needs 20 GiB free disk space to install the model, and it decides
  eligibility itself. We used `chrome://on-device-internals` to diagnose it, and added a user-started,
  progress-tracked download.
- **App Check for an extension.** There is no attestation provider for `chrome-extension://` origins, so
  development uses App Check debug tokens (allowed by the rules). The tokens are kept out of the repository and
  out of production builds.
- **Trustworthy shopping links.** Models can invent URLs. We match each offer line to the Google Search
  grounding sources that support it, and show a Purchase button only when a verified source exists.

## Accomplishments that we're proud of
- **Real hybrid inference, verified live:** the same Firebase AI Logic model reports `on_device` for Gemini
  Nano and `in_cloud` for Gemini, with nothing simulated.
- **A privacy promise enforced in code:** highly sensitive data can't reach the cloud, and a local-only
  request can't silently fall back.
- Encrypted Firestore sync, where even the database sees only ciphertext.
- A broad, practical life organiser that still feels calm and readable.

## What we learned
- On-device AI changes what's acceptable to build: an assistant can read a passport if it never leaves the
  laptop.
- Transparency builds trust. Showing *where* each answer ran and *which* rule applied matters as much as the
  answer itself.
- Grounding with Google Search, combined with strict link validation, makes cloud answers useful without
  making them risky.

## What's next for Day In Life
- Remote Config for model and feature rollout.
- Opt-in Gmail, Calendar and Tasks connections with incremental scopes.
- Encrypted attachments in Cloud Storage, and account deletion through Cloud Functions.
- Publishing to the Chrome Web Store with production App Check.

## Built with
`chrome-extension` · `manifest-v3` · `gemini-nano` · `chrome-built-in-ai` · `prompt-api` · `firebase-ai-logic` ·
`gemini` · `google-search-grounding` · `firebase-app-check` · `firebase-authentication` · `cloud-firestore` ·
`react` · `typescript` · `vite` · `zod` · `web-crypto` · `vitest`

---

## Pre-submit checklist
- [ ] YouTube video is **Public**, under 3:00, in English or with English subtitles; the link is pasted above.
- [ ] GitHub repo is **public** and the **Apache-2.0** licence shows in the About section.
- [ ] Screenshots uploaded: Today, Hybrid AI lab (both badges), Vault, Safe Browsing, Shopping.
- [ ] Testing instructions point judges to `README.md` → `docs/local-development.md`.
- [ ] No secrets in the repo: `.env.development.local` and `extension-key.pem` are git-ignored.
