# Three-minute demo

**Setup before recording:** dev build loaded, Gemini Nano downloaded (`chrome://on-device-internals`
shows the model ready), Firebase configured, signed out, no data.

| Time | Action | Say |
|---|---|---|
| 0:00 | Open side panel (Alt+Shift+D). Today is empty. Click **Load demo data**. | "DAYLIFE organises your life admin — locally first." |
| 0:15 | Today: due bills, reminders, renewal of car insurance. | "Everything here is demo data, clearly labelled." |
| 0:30 | Open the **Hybrid AI lab**. Show the environment table. Run **On-device only** → badge shows `on_device`. | "This is Firebase AI Logic running Gemini Nano in Chrome. The SDK itself reports where it ran." |
| 0:50 | Run **Cloud only** → `in_cloud`. Run **Prefer on-device** → `on_device`. | "Same SDK, same code path, hybrid." |
| 1:05 | Turn on airplane mode / offline. Ask: *"What bills are due this month?"* | "Private data stays local — works offline." |
| 1:25 | Vault: set a passphrase, add a passport document. Show it is `HIGHLY_SENSITIVE`. Ask about it — transparency bar shows **LOCAL_ONLY**. Try forcing cloud → blocked. | "Highly sensitive data can never go to the cloud — not even by fallback." |
| 1:50 | On a shopping page: right-click → **Save to DAYLIFE → Save product**. Ask for research → consent sheet appears for cloud. | "Cloud only when it's public data and you approve." |
| 2:15 | Paste a phishing email into **Safety check** → risky link + scam signals highlighted. | "Built-in protection." |
| 2:35 | Settings → Privacy Centre: export, remove demo data, AI audit log. | "You can see and control every AI decision." |
| 2:50 | Close. | "DAYLIFE — your life. Organised. Intelligent. Protected." |
