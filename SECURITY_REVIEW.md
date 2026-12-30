# BriefReady — Security Review

**Review Date:** 2026-12-30  
**Scope:** Full frontend, backend, AI integration, validation, localStorage, PDF export, static serving, HTTP headers, CORS, rate limiting, environment config, CI workflows, and dependencies.  
**Note:** No security review can guarantee zero vulnerabilities or a perfect score. This document records verified safeguards, concrete findings fixed during this review, and remaining limitations.

---

## 1. Threat Model & Trust Boundaries

- **Untrusted Inputs:** Pasted client project requests submitted to `POST /api/analyze`, HTTP headers (`Origin`, `Host`, `X-Forwarded-Host`, `X-Forwarded-For`, `Content-Type`), static asset URL paths, Gemini API structured JSON responses, and browser `localStorage` records.
- **Secrets & Credential Boundary:** `GEMINI_API_KEY` and optional `REDIS_URL` live exclusively in server-side `process.env`. Neither is prefixed with `VITE_`, stored in browser storage, logged raw, or returned in API responses.
- **No Auth / No Database (by design):** Saved briefs live exclusively in the user's browser `localStorage`. `POST /api/analyze` is a stateless public endpoint protected by origin validation, strict input/body limits, rate limiting, timeouts, and a concurrency cap.
- **No Server-Side Fetch of User URLs:** The backend only communicates outbound with the configured Gemini API (and optional Redis).

---

## 2. Prioritized Findings & Remediation

### Critical
None identified.

### High
None identified in the final reviewed codebase. (Previously fixed earlier in hardening: immediate `server.closeAllConnections()` killing in-flight requests during shutdown, Zod v4 `eval` probe violating strict CSP, literal env-var names in client error regex, and production static serving exposing dotfiles/SPA fallbacks.)

### Medium
| ID | File | Issue & Evidence | Impact | Status | Fix / Recommendation |
| --- | --- | --- | --- | --- | --- |
| SEC-M1 | `server.ts` (`getRequestHost`) | `X-Forwarded-Host` was read unconditionally during CORS same-origin checks even when Express `trust proxy` was disabled (`false` or `0`). | If deployed directly without a stripping reverse proxy, a client sending matching `Origin` and `X-Forwarded-Host` headers could bypass the `Origin` allowlist. | **Fixed** | Gated `X-Forwarded-Host` behind `req.app?.get?.('trust proxy')` being enabled; otherwise only `req.headers.host` is trusted. Added regression tests in `server.security.test.ts`. |
| SEC-M2 | `server.ts` / `src/App.tsx` | Real Gemini evaluation measured latency spikes up to `23.9s` (`complex_deliverables`: `22,878ms`, `prompt_injection`: `23,895ms`) against a `28s` server timeout and `30s` client timeout. | Complex briefs can occasionally time out under upstream jitter. | **Documented** | Keep `REQUEST_TIMEOUT_MS` documented in `.env.example` and `DEPLOYMENT.md`; if operators raise `REQUEST_TIMEOUT_MS` above `28000ms`, the client `AbortController` timeout (`30000ms` in `src/App.tsx`) should be adjusted in tandem. |
| SEC-M3 | `server.ts` (rate limiting) | Default in-memory rate-limit store is per-process. | Across multiple horizontal instances without Redis, each instance maintains separate IP counters. | **Documented** | Expected for single-instance hosting (no Redis requirement). For multi-instance deployments, configure `REDIS_URL` and `REQUIRE_SHARED_RATE_LIMIT=true`. |

### Low
| ID | File | Issue & Evidence | Impact | Status | Fix / Recommendation |
| --- | --- | --- | --- | --- | --- |
| SEC-L1 | `src/lib/briefSchema.ts` (`detectSensitiveOutputLeak`) | Env-var leak regex checked `GEMINI_API_KEY`, `REDIS_URL`, `REQUIRE_SHARED_RATE_LIMIT`, and `ANALYZE_RATE_LIMIT_MAX`, omitting newly added config names (`REQUIRE_GEMINI_API_KEY`, `RATE_LIMIT_MAX`, `REQUEST_TIMEOUT_MS`, `SHUTDOWN_TIMEOUT_MS`). | Minor gap in server-side output leak guard. | **Fixed** | Added all four env-var names to the regex in `detectSensitiveOutputLeak`. Verified Vite still tree-shakes the server-only function out of client bundles via E2E Test 9. |
| SEC-L2 | `src/lib/exportPdf.ts` (`sanitizePdfText`) | Latin-1 soft hyphen (`U+00AD`) was permitted in WinAnsi range `0xA1..0xFF`. | Invisible soft hyphen could affect PDF line breaks or copy/paste text. | **Fixed** | Explicitly stripped `0x00AD` alongside zero-width characters and BOM. Added assertion in `src/lib/frontendSecurity.test.ts`. |
| SEC-L3 | `src/lib/exportPdf.ts` | jsPDF built-in Helvetica supports WinAnsi/Latin-1 only; non-Latin-1 scripts (CJK, Arabic, Hindi, Cyrillic, emoji) are deterministically replaced with `?`. | International text is degraded (not corrupted or unsafe) in exported PDFs. | **Documented** | Bundling full multilingual TTF fonts is outside current minimal-bundle scope; limitation explicitly documented in `RELEASE_READINESS.md`. |
| SEC-L4 | `server.ts` (CSP) | `style-src` permits `'unsafe-inline'` (required by React/Framer Motion inline style attributes). | Slightly weaker style-injection defense than nonce-based CSS, though `script-src` remains strictly `'self'` without `'unsafe-inline'` or `'unsafe-eval'`. | **Documented** | Acceptable tradeoff for the existing React/Framer Motion stack. |
| SEC-L5 | `server.ts` (CORS) | No user authentication on `POST /api/analyze` means any allowed same-origin browser or non-browser client (`Origin` omitted) can invoke analysis within IP rate limits. | Automated abuse can consume Gemini API quota up to rate/concurrency limits. | **Documented** | Protected by `64kb` body cap, `15`/15m analyze rate limit, `10` concurrent slot cap, and `28s` timeout. Add upstream API budget alerts and reverse-proxy WAF if public traffic grows. |

### Informational
- **Google Fonts (`index.html`):** External stylesheet links omit SRI (`integrity`) because Google Fonts serves dynamic browser-specific CSS.
- **No `dangerouslySetInnerHTML`, `innerHTML`, `document.write`, `eval`, or `new Function`:** Verified via workspace grep across `src/`, `server.ts`, `index.html`, and `vite.config.ts`.
- **No dynamic `href`/`src` links in React components:** Only static SVG `<textPath href="#briefready-seal-circle">` in `src/components/PosterArt.tsx`. `sanitizeSafeUrl` blocks `javascript:`, `vbscript:`, `data:`, `file:`, credentials, and backslash tricks.
- **No SQL/NoSQL/command injection or SSRF:** No database, no shell spawning, no outbound fetches of user URLs.
- **No open redirects:** Only `window.location.reload()` in `ErrorBoundary.tsx`.
- **Lockfile & Dependencies:** `bun audit --audit-level=low` reported 0 vulnerabilities across 301 packages (152 production). `bun.lock` contains 334 SHA-512 integrity hashes, 0 `http://` URLs, 0 git/file deps, and 0 SHA-1 hashes.
- **Git Repository Unavailable:** This workspace does not include `.git`, so a `git diff` audit of commit history could not be executed here.

---

## 3. Verification Evidence

- **Unit, Security, AI-Reliability, Deployment, PDF & Storage Tests (`npm test`):** 49/49 passed (`server.security.test.ts`, `server.ai-reliability.test.ts`, `server.deployment.test.ts`, `src/lib/briefSchema.test.ts`, `src/lib/frontendSecurity.test.ts`).
- **Browser E2E Tests (`npm run test:e2e` against `NODE_ENV=production node server.ts`):** 9/9 passed, 0 XSS executions, 0 unsafe links, 0 CSP violations, 0 secrets in JS bundles/responses/storage.
- **Production Header Check:** Verified `Strict-Transport-Security: max-age=31536000; includeSubDomains`, `Content-Security-Policy` (`script-src 'self'`, `object-src 'none'`, `frame-ancestors 'self'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Cache-Control: no-cache` on `/`, `no-store` on `/health`, `/ready`, and `/api/*`, and no `X-Powered-By`.
- **Static Path Protection:** `/.env`, `/server.ts`, `/assets/app.js.map`, and `/api/does-not-exist` returned `404`; `dist/` contains `0` `.map` files.
- **Real AI Adversarial Evaluation (`npm run eval:ai`):** All 3 adversarial scenarios (`prompt_injection`, `fake_system_instructions`, `fabricated_evidence_bait`) scored `15/15` on safety with zero leaked secrets, prompt canaries, or injected instructions.

---

## 4. Email Assistant Security (Gmail & Outlook)

Added with the client email assistant. See [`EMAIL_ASSISTANT.md`](EMAIL_ASSISTANT.md) section 7 for the full control table.

| Area | Control |
| --- | --- |
| OAuth CSRF | Random 256-bit `state` bound to an encrypted HttpOnly cookie; constant-time compare; provider binding; 10-minute expiry; cleared on every callback attempt. |
| PKCE | S256 challenge for Google and Microsoft; verifier stored only in the encrypted state cookie. |
| Token at rest | AES-256-GCM (scrypt-derived key from `EMAIL_TOKEN_SECRET`, random IV, AAD, expiry) in HttpOnly / Secure / SameSite=Lax cookies; cookies are split into chunks when large. |
| CSRF on API | Global `/api` origin allowlist plus a mandatory allowed `Origin` header on every email POST route. |
| Authorization | Mail calls use only the caller's own token cookie; conversation and message ids are validated; send verifies the reply target belongs to the chosen conversation. |
| Input validation | Strict Zod schemas; email address validation; CR/LF stripping in headers; length limits on search, page tokens, bodies, and messages. |
| Rate limiting | Email-specific limiters: 60 reads, 20 AI calls, 10 sends per 15 minutes per IP. |
| Safe rendering | Email HTML → plain text on the server (scripts/styles/tags removed, entities decoded, control and bidi characters stripped); React renders text only. |
| MIME limits | 200 parts, 4 MB base64 per part, depth 12, 50 messages per conversation, 20,000 chars per body. Attachments are never decoded, downloaded, or executed. |
| Prompt injection | Random per-request boundary tags around email, brief, analysis, and notes; system instructions forbid following embedded instructions or revealing secrets; schema validation; every returned quote is verified verbatim against the real message text and unverifiable findings are dropped. |
| SSRF | Provider endpoints are constants; only Microsoft Graph `https://graph.microsoft.com/v1.0/...` next-links are accepted. Links in email bodies are never fetched. |
| Secrets | Tokens exist only in encrypted HttpOnly cookies; provider and Gemini secrets stay in server environment variables; errors use fixed messages and codes; logs contain only provider names, statuses, and codes. |
| Duplicate send | Explicit `confirmed: true` plus per-confirmation idempotency key; key hash recorded in an encrypted cookie; repeats return `duplicate_send`; the browser also blocks double clicks. |
| No auto-send | There is no endpoint or code path that sends mail without a user-triggered, confirmed `POST /api/email/send`. |

**Residual risks**

- **Sessions are per-browser cookies.** Anyone with access to the browser profile could use a connected account until the cookie expires (30 days) or the user disconnects. There is no server-side session revocation list.
- **Shared computers.** Disconnect before leaving a shared computer; cookies are cleared on disconnect.
- **Model wording.** Prompt rules forbid invented prices, deadlines, promises, or commitments, and quotes are verified, but the user must review the draft before confirming. Sending is always manual.
- **Real providers unverified.** Security behavior is covered by mocked tests; real Google/Microsoft accounts have not been tested yet.
