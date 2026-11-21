# Security

## Threat model

| Threat | Controls |
|---|---|
| Private data sent to the cloud | Deterministic policy router; `HIGHLY_SENSITIVE` local-only; SDK guard against silent cloud fallback; per-request consent for non-public cloud calls; transparency + audit log |
| Malicious page content / prompt injection | Page reading only on user action; sanitised, nonce-fenced untrusted content; injection indicators shown; model output schema-validated; model can only propose allow-listed actions; consequential actions need confirmation |
| Reading sensitive pages | Sign-in, payment and banking URLs are refused; no host permissions, `activeTab` only; no injection into password or payment fields |
| Phishing / scams | Link analysis (punycode, IP hosts, userinfo, shorteners, brand lures…), scam phrase detection |
| Local data theft | Vault: PBKDF2-SHA256 (600k) KEK wrapping a random AES-GCM DEK, AAD per record, DEK in memory only, idle auto-lock, recovery code |
| Cross-user access in the cloud | Firestore/Storage rules: owner-only, schema-checked, deny by default, ciphertext-only for `CONFIDENTIAL`+, monotonic versions |
| Abuse of backend | Callables require Auth + App Check (limited-use tokens, replay protection), input validation, rate limits, no payload logging |
| Code injection | MV3 CSP `script-src 'self'`; no `eval`, no `new Function`, no remote code, no model-generated code execution |
| Token leakage | OAuth tokens never enter prompts or storage beyond Chrome's identity cache; incremental scopes; revoke on disconnect |
| Message spoofing | Background message router checks sender origin/ID and validates message schemas |

## Secrets

Firebase web config values are identifiers, not secrets. The following must never be committed:
`.env*.local` (App Check debug token), `extension-key.pem`, `.firebaserc`, service account keys, user data.
They are listed in `.gitignore`. `.env.example` must contain placeholders only.

## App Check in production

App Check has no attestation provider for `chrome-extension://` origins, and reCAPTCHA providers load remote
scripts that the MV3 CSP blocks. Day In Life therefore:

- uses a **debug token** only in development builds (`npm run build:dev`);
- **fails the production build** if `VITE_APPCHECK_DEBUG_TOKEN` is set;
- keeps cloud AI and sync **disabled** in production builds (`appCheckAvailable = firebaseConfigured && isDevBuild`).

A public release with cloud features needs a backend proxy with its own abuse protection, or a supported
App Check provider for extensions.

## Known limitations

- Rules emulator tests (`firebase/rules.test.ts`) need Java 11+ and `firebase-tools`.
- On-device output quality is limited; all structured output is validated and has deterministic fallbacks.
- `npm audit` may report advisories in transitive dev/build dependencies; review before release.

## Reporting

Please report vulnerabilities privately to the maintainers rather than opening a public issue.
