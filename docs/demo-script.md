# Day In Life — 3-minute demo script

**What the video has to prove:** one Chrome extension that runs Gemini Nano **on your device** through
**Firebase AI Logic**, uses the **cloud only when it must**, and keeps your personal data **locked and private**.

**How to use this script:** each scene tells you what to **click**, what to **type or paste** (copy the exact
text from the grey boxes), and what to **say**. Read the "Say" lines slowly. Waiting time can be cut out
later.

| # | Scene | Time | Proves |
|---|---|---|---|
| 1 | Hook | 0:00–0:10 | What it is |
| 2 | One model, three modes | 0:10–0:35 | Hybrid AI · Gemini Nano · Firebase AI Logic · App Check |
| 3 | Your day, answered privately | 0:35–0:55 | On-device answers from your own records |
| 4 | The encrypted vault | 0:55–1:30 | ★ Encryption · sensitive data never leaves |
| 5 | Save from any page | 1:30–1:45 | Page access only when you ask |
| 6 | Scam, link and privacy checks | 1:45–2:05 | ★ Local security tools |
| 7 | Smart shopping with live prices | 2:05–2:30 | Cloud AI with Google Search · personal-data block |
| 8 | Firebase backbone | 2:30–2:48 | Authentication · Firestore (encrypted) · App Check enforced |
| 9 | All features slide | 2:48–3:00 | Everything in one view |

---

## Part A — Get ready (10 minutes, not recorded)

1. **Chrome:** maximise the window and pick light theme.
2. **Side panel:** press **Alt+Shift+D**, drag its left edge to make it **wide** (about half the screen), then
   click inside it and press **Ctrl + +** once.
3. **Warm up Gemini Nano:** click the **flask icon** (Hybrid AI lab) → **On-device only** once, then wait
   for a result. The first local call is slow, and doing it now keeps it out of the recording.
4. **Fresh demo data:** **Settings** → **Remove demo data** → **Load demo data**.
5. **Vault:** create it now if you haven't (passphrase of 10+ characters, e.g. `Demo-Vault-2026!`), save
   the recovery code, then click the **lock icon** to lock it again. On camera you will only **Unlock**.
6. **Delete any old passport** in the Vault so you can add it fresh on camera.
7. **Firestore check:** Settings → make sure you're **signed in** and **Cloud sync** is on → **Sync now**.
8. **Open these 4 tabs, in this order:**
   1. `https://en.wikipedia.org/wiki/Compound_interest`
   2. A blank tab with `docs/demo-features-slide.html` open (drag the file into Chrome)
   3. Firebase console → **Firestore** → `users` → your uid → `bills` → open any bill
   4. Firebase console → **App Check** → **APIs** tab (scrolled so **Firebase AI Logic** is visible)
9. Open **Notepad** with Part B pasted in, so you can copy from it quickly.
10. **Never open DevTools on camera.** Dev builds print the App Check debug token there.

---

## Part B — All the data you'll need (copy from here)

**Scene 2 — Hybrid AI lab test text**
```
I just got a library card and borrowed three books on Japanese cooking. Can't wait to start!
```

**Scene 3 — Ask questions**
```
Which bills do I need to pay in the next two weeks?
```

**Scene 4 — Vault document**
- Title: `Passport`
- Category: **Identity**
- Text to paste in **Fill in automatically**:
```
PASSPORT. Type: P. Surname: SAMPLE. Given names: ALEX. Passport No: 000000000. Nationality: British Citizen. Date of issue: 14 MAR 2021. Date of expiry: 14 MAR 2031. Authority: HMPO.
```
- Ask question:
```
When does my passport expire?
```

**Scene 6 — Safe Browsing**
- Message:
```
URGENT: Your bank account is suspended. Verify your password and card number within 24 hours at http://secure-bank-verify.xyz/login or it will be closed.
```
- Link:
```
http://192.168.4.20@login.mybank.com.verify-account.top/secure
```
- Redact:
```
Hi, it's Jane. Call me on 07700 900123 or email jane.doe@example.com. My card is 4111 1111 1111 1111.
```

**Scene 7 — Shopping**
- Product: `iPhone 16 128GB`
- Personal-data test: `iPhone 16 for jane.doe@example.com`

*All personal details above are fictional test values (UK drama phone range, example.com, a standard test card).*

---

## Part C — The shots

### 1 · Hook (0:00–0:10)
**Screen:** Wikipedia tab on the left, side panel on **Today** on the right (bills, tasks and events visible).
**Do:** Nothing. Just slowly hover over the Today cards.
**Say:**
> "This is Day In Life — an AI life companion inside Chrome. It runs Gemini Nano right on your device
> through Firebase AI Logic, and only uses the cloud when it truly has to."

### 2 · One model, three modes (0:10–0:35)
**Do:**
1. Click the **flask icon** → paste the **Scene 2 text** into the box.
2. Click **On-device only**. The result shows a green badge, `inferenceSource=on_device`.
3. Click **Cloud only**. The result shows a blue badge, `inferenceSource=in_cloud`.
4. Click **Prefer on-device**. The result shows `on_device`.
5. Hover over the **Safety guard** box at the bottom.

**Say:**
> "Same Firebase AI Logic model, three modes. That green and blue label isn't ours — it's the SDK
> reporting where the AI actually ran. Cloud calls are protected by Firebase App Check. And if Gemini Nano
> isn't available, a private request is refused — it's never quietly sent to the cloud."

### 3 · Your day, answered privately (0:35–0:55)
**Do:**
1. Click **Ask** → paste `Which bills do I need to pay in the next two weeks?` → press **Enter**.
2. When the answer appears (the demo bills: Electricity £104.20 and Broadband £32), click **How this was processed**
   under it.

**Say:**
> "Ask anything about your own life — bills, tasks, documents. The answer is built on-device from your
> records, shows which records it used, and tells you exactly where it ran and which privacy rule applied."

### 4 · The encrypted vault (0:55–1:30) ★ security
**Do:**
1. Click **Vault** → type your passphrase → **Unlock**.
2. Click **Add** → set **Category** to **Identity** and **Title** to `Passport`.
3. Paste the **passport text** into **Fill in automatically** → **Extract from text**. The fields fill in
   (expiry 14 Mar 2031) and the transparency bar shows *on-device*.
4. Point at the **Highly sensitive** badge → **Save document**.
5. Click **Ask** → paste `When does my passport expire?` → Enter → **How this was processed** → point at
   **local only**.

**Say:**
> "Personal documents go into a vault encrypted on your device with AES-GCM. The key lives only in memory,
> and the vault locks itself when you step away. Gemini Nano reads the passport and fills the form —
> locally. Identity, health and financial records are marked highly sensitive, so only on-device AI is
> ever allowed to touch them."

### 5 · Save from any page (1:30–1:45)
**Do:**
1. Go to the **Wikipedia** tab → right-click anywhere on the article → **Save to Day In Life** →
   **Save article (read later)**.
2. The side panel shows the captured article → click **Save**.

**Say:**
> "It only reads a page when you ask — there's no background access to your browsing. And it refuses
> to read sign-in, payment or banking pages, even if you ask."

### 6 · Scam, link and privacy checks (1:45–2:05) ★ security
**Do:**
1. **Life** → **Safe Browsing** → **Message** → paste the **message** → **Check message**. Red warning
   signs appear.
2. **Link** → paste the **link**. It checks instantly, shows the **real destination** (`verify-account.top`) and
   flags the hidden `@` trick, no encryption (http) and the fake subdomains.
3. **Redact** → paste the **redact text** → the phone number, email and card number are masked.

**Say:**
> "Built-in safety checks: scam messages, suspicious links, and a redact tool that strips your personal
> details before you share text anywhere. All of it runs on your device."

### 7 · Smart shopping with live prices (2:05–2:30)
**Do:**
1. **Life** → **Shopping** → **Find the best price** → type `iPhone 16 128GB` → **Search** (cut the wait).
2. Show the retailer rows with prices → click one **Purchase** button. The retailer's page opens in a new tab;
   switch back.
3. Clear the box → type `iPhone 16 for jane.doe@example.com`. A red banner appears and **Search** is
   disabled.

**Say:**
> "When you need the live web, it uses Gemini in the cloud with Google Search grounding. Only the product
> name is sent — personal details are blocked before anything leaves. Purchase links come straight from
> the search sources, and it never buys anything on your behalf."

### 8 · Firebase backbone (2:30–2:48)
**Do:**
1. Side panel → **Settings** → show **Signed in** with Google → click **Sync now**.
2. **Firestore** tab → refresh → the open bill shows only an `enc` field (encrypted text).
3. **App Check** tab → point at **Firebase AI Logic — Enforced**.

**Say:**
> "Firebase Authentication signs you in. Firestore syncs your life across devices — and confidential
> records are encrypted before they leave, so even the database only sees ciphertext. App Check is
> enforced on every AI call."

### 9 · All features slide (2:48–3:00)
**Do:** Switch to the **features slide** tab → press **F11** for full screen. Hold for about 10 seconds.
**Say:**
> "Day In Life. Your life — organised, intelligent, protected."

The slide (`docs/demo-features-slide.html`) shows:

| Hybrid AI | Privacy & security | Life organiser |
|---|---|---|
| Gemini Nano on-device via Firebase AI Logic | AES-GCM encrypted vault, auto-lock | Today briefing · Ask in plain English |
| Cloud Gemini only when needed | Highly sensitive data stays local-only | Bills, subscriptions & spending insights |
| Three modes: on-device · cloud · prefer on-device | Never silently falls back to cloud | Tasks, reminders, events & goals |
| Google Search grounding for live prices | Scam, link & personal-data checks | Shopping: compare, best price, Purchase links |
| Every answer shows where it ran | No access to sign-in or payment pages | Warranties, insurance & car service |
| **Firebase:** AI Logic · App Check · Auth · Firestore | Encrypted sync · export & erase anytime | Reading list, research & health records |

---

## After recording
- Cut the waiting frames → export at 1080p → upload to YouTube as **Public**, with English subtitles.
- Make the GitHub repo **public** and check that the Apache-2.0 licence shows in the **About** section.

## If something goes wrong on camera
| Problem | Quick fix |
|---|---|
| On-device is slow or fails | Cut the wait; if it fails, open the lab → **Recheck**, then rerun. |
| Cloud button is greyed out | Settings → turn on **Allow cloud AI**. |
| Vault won't save the passport | The vault is locked: unlock it first (yellow banner). |
| No **Purchase** buttons | Search again; buttons appear only when Google Search gives a verified link. |
| Firestore shows plain fields | The vault was locked during sync: unlock it → **Sync now** → refresh. |
