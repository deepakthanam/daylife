# Day In Life — presentation (9 slides)

> One idea per slide. Keep the text short: the bullets are what goes on the slide, and the *Speaker note*
> is what you say. Visual suggestions are in [brackets].
> Colours from the app: cream `#f6f2ea`, ink-blue `#3b5b85`, green `#3f7a5a`, amber `#9a6514`, burgundy
> `#8a3b4a`. Headings use a serif (Palatino or Georgia) and body text a sans-serif (Segoe UI).

---

## Slide 1 — Title
**Day In Life**
*Your life — organised, intelligent, protected.*

A private AI life companion for Chrome
Gemini Nano on-device · Firebase AI Logic · cloud only when it must

[Logo `public/icons/icon128.png`, centred on cream]

*Speaker note:* "Day In Life is an AI companion that lives in Chrome — and keeps your life on your device."

---

## Slide 2 — The problem
**Life admin is scattered — and AI wants all of it**

- Bills, passports, warranties and appointments are spread across tabs, inboxes and drawers
- Scam messages and fake links arrive every week
- Most AI assistants upload *everything* to the cloud — even your passport

[Three icons: scattered papers · fishing hook · document flying to a cloud]

*Speaker note:* "We needed help, but not at the cost of handing over our most private documents."

---

## Slide 3 — The solution
**One side panel. Local by default.**

- Organises your day, money, documents and shopping
- Answers questions in plain English
- Runs on **Gemini Nano on your device**
- Uses cloud Gemini **only** when a task needs the live web

[Screenshot: the side panel on Today, next to a web page]

---

## Slide 4 — Hybrid AI, made visible
**Same Firebase AI Logic model, three modes**

| Mode | Runs on |
|---|---|
| On-device only | Gemini Nano |
| Cloud only | Gemini (cloud) |
| Prefer on-device | Nano first, cloud if allowed |

- Every answer shows **where it actually ran** (the SDK's `inferenceSource`)
- A private request **never** silently falls back to the cloud

[Screenshot: Hybrid AI lab with a green `on_device` badge and a blue `in_cloud` badge]

---

## Slide 5 — Privacy by design
**Your most sensitive data never leaves the device**

- 🔒 **Encrypted vault:** AES-GCM, key held only in memory, auto-locks
- 🏷️ **Every record is classified:** public → personal → confidential → highly sensitive
- 📍 Identity, health and financial records are processed **on-device only**
- 👁️ "How this was processed" on every answer
- 🚫 Never reads sign-in or payment pages · never buys or sends anything for you

[Screenshot: Vault with the "Highly sensitive" badge, and the transparency bar showing "local only"]

---

## Slide 6 — Safety tools
**Built-in protection while you browse**

- **Scam check:** flags urgent, phishing-style messages
- **Link check:** reveals the real destination, `@` tricks and fake subdomains, without opening the link
- **Redact:** masks phone numbers, emails and card numbers before you share text
- All of this runs **on your device**

[Screenshot: Link check showing the real domain and red warnings]

---

## Slide 7 — Smart shopping with Google Search
**Best price, without giving away who you are**

- Cloud Gemini + **Google Search grounding** finds live prices
- Only the **product name** is sent; personal details are blocked
- **Purchase** buttons link only to verified search sources
- Never buys anything automatically

[Screenshot: retailer rows with Purchase buttons, and the red block banner for an email address]

---

## Slide 8 — How it's built
**Chrome + Firebase, end to end**

```
Chrome side panel (React + TypeScript, MV3)
      │
      ▼
Policy engine ── classifies data ── LOCAL_ONLY / PREFER_LOCAL / CLOUD_ALLOWED / USER_APPROVAL
      │
      ▼
Firebase AI Logic ──► Gemini Nano (on-device)
                  └─► Gemini in cloud (+ Google Search) ◄── App Check enforced
      │
      ▼
Firebase Auth (Google sign-in) · Firestore sync (confidential = encrypted before upload)
```

- Structured JSON output validated with Zod · strict CSP, no `eval` · 63 unit tests

---

## Slide 9 — Everything in one view
**Day In Life — all features**

| Hybrid AI | Privacy & security | Life organiser |
|---|---|---|
| Gemini Nano on-device via Firebase AI Logic | AES-GCM encrypted vault, auto-lock | Today briefing · Ask in plain English |
| Cloud Gemini only when needed | Highly sensitive data stays local-only | Bills, subscriptions & spending insights |
| Three modes, source shown on every answer | Never silently falls back to the cloud | Tasks, reminders, events & goals |
| Google Search grounding for live prices | Scam, link & personal-data checks | Shopping: compare, best price, Purchase links |
| Structured output, validated | Encrypted Firestore sync · App Check | Warranties, insurance, reading list, health |

**github.com/deepakthanam/daylife** · Apache-2.0
*Your life — organised, intelligent, protected.*

[You can also use `docs/demo-features-slide.html`, the same layout ready to screenshot.]
