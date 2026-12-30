# BriefReady — Test Report

**Report Date:** 2026-12-30  
**Runtime:** Node.js `v22.24.0`, Bun `1.4.5`, Chromium (Playwright CLI `0.1.22`)

---

## 1. Summary of Commands Executed & Actual Results

| Check | Command | Result | Details |
| --- | --- | --- | --- |
| TypeScript typecheck | `npm run lint` (`tsc --noEmit`) | **PASS** | Zero type errors |
| Production build | `npm run build` (`vite build` via `compile_applet`) | **PASS** | Build succeeded; `0` `.map` files in `dist/` |
| Lockfile install check | `bun install --frozen-lockfile --ignore-scripts` | **PASS** | Checked 220 installs across 332 packages (no changes) |
| Full automated unit/API/security suite | `npm test` | **PASS** | **49/49 passed, 0 failed** (`12.64s`) |
| Dependency audit (low+) | `npm run audit:report` | **PASS** | `0` vulnerabilities (301 packages checked) |
| Dependency audit (prod, moderate+) | `npm run audit:prod` | **PASS** | `0` vulnerabilities (152 production packages checked) |
| Dependency audit (high+) | `npm run audit` | **PASS** | `0` vulnerabilities (301 packages checked) |
| Browser E2E suite (production server) | `E2E_BASE_URL=http://127.0.0.1:3299 npm run test:e2e` against `NODE_ENV=production node server.ts` | **PASS** | **9/9 passed, 0 failed** |
| Real AI evaluation (no key check) | `GEMINI_API_KEY="" npm run eval:ai` | **NOT RUN (expected)** | Printed `STATUS: NOT RUN` cleanly, exit `0` |
| Real AI evaluation (live Gemini API) | `npm run eval:ai` | **PASS** | **11/11 passed**, avg `100/100`, avg latency `9,545 ms` |
| Production shutdown smoke check | `kill -TERM` on `NODE_ENV=production node server.ts` | **PASS** | Exit code `0` |

**Failed Tests:** `0`  
**Skipped Tests:** `0` (in CI/default suites)

---

## 2. Automated Test Suite Coverage (`npm test` — 49 tests)

1. **`server.security.test.ts`**
   - Security headers (`CSP`, `HSTS`, `nosniff`, `Referrer-Policy`, `CORP`, no `X-Powered-By`).
   - Strict body validation (`400`), malformed JSON / trailing bytes (`400`), oversized payload (`413`), unsupported `Content-Type` (`415`), unsupported method (`405`), unknown `/api/*` (`404`).
   - Restrictive CORS allowlist, origin syntax rejection, same-origin `Host`, trusted-proxy `X-Forwarded-Host`, and spoofed `X-Forwarded-Host` rejection when `trustProxy: false`.
   - Rate limiting (`429`), shared rate-limit store across instances, `REDIS_URL` validation/dev fallback, `503` on missing API key without leaking env names.
   - Request timeout (`504`) with `AbortSignal` cancellation, non-cancellable slot retention, concurrency cap (`503`), client disconnect abort, error/log secret redaction (`sanitizeForLog`), and linear-time evidence matching.
2. **`server.ai-reliability.test.ts`**
   - Schema `additionalProperties: false` enforcement on all nested objects.
   - Random nonce boundary tags around untrusted prompts and prompt-injection rules.
   - Blocking AI responses containing API keys, internal env var names, or system-prompt canaries (`502`).
   - Contradiction flagging (`unclear` + `Conflict` + high-priority question).
   - Rejecting fabricated, approximate, punctuation-only, or quote-less claims from `confirmed`.
   - Rejecting unexpected fields, invalid enums, incomplete payloads, and null bytes.
3. **`server.deployment.test.ts`**
   - `validateProductionConfig` acceptance and rejection across invalid ports, timeouts, rate limits, `TRUST_PROXY=true`, wildcard `*` origins, invalid URLs, missing `REDIS_URL` / `GEMINI_API_KEY` when required.
   - `parseTrustProxy` behavior.
   - `GET /health` (`200`, `no-store`, `405` on `POST`, exempt from `/api` rate limiting).
   - `GET /ready` (`200` when ready; `503` when unconfigured, missing `dist/index.html`, or shutting down; zero secret leakage).
   - `createGracefulShutdown` draining in-flight `200` requests cleanly and releasing keep-alive sockets, plus force-closing hung connections after drain timeout.
   - Production static blocking of dotfiles (`/.env`, `/%2eenv`, `/.git/config`), `.map`, `/server.ts`, `/package.json`, `/bun.lock`, `/tsconfig.json`, `/vite.config.ts`, `/DEPLOYMENT.md`, `/node_modules/*`, and missing `/assets/*` while serving valid assets, `/src/assets/*`, and SPA fallback with `Cache-Control: no-cache`.
4. **`src/lib/briefSchema.test.ts`**
   - Verbatim & multi-line evidence matching, highlight splitting, `missing` evidence stripping, question priority sorting, status counts/filters, and plain-text copy formatting.
5. **`src/lib/frontendSecurity.test.ts`**
   - SSR XSS escaping across `BriefWorkbench` and `SavedBriefsView`.
   - `sanitizeSafeUrl` blocking dangerous schemes and credentialed/backslash URLs.
   - Hardened `localStorage` loading (corrupted JSON, non-array, >2 MB oversized, legacy v1 seed purge, quota error handling, `MAX_SAVED_BRIEFS` cap).
   - Field normalization, control/bidi stripping, duplicate brief/item ID deduplication, edit/rename/delete sibling isolation.
   - PDF sanitization (including `U+00AD` soft hyphen, `U+202E` bidi override, `U+200B` ZWSP, smart quotes, emoji/CJK placeholders), filename slugging, multi-page cap (`<= 50` pages), valid `%PDF-` output, and `ErrorBoundary`.

---

## 3. Critical User Journey Coverage (`npm run test:e2e` — 9 browser tests)

| # | Journey / Scenario | Duration | Status |
| --- | --- | ---: | :---: |
| 1 | Enter brief -> submit -> verify confirmed/unclear/missing + evidence -> deliverables/questions tabs -> edit/add/delete -> save -> reload -> verify persistence -> copy updated brief -> export valid `%PDF-...%%EOF` PDF | 29,733 ms | PASS |
| 2 | Empty, too-short, and oversized (`25,000` -> capped `20,000`) input handling | 11,816 ms | PASS |
| 3 | Malformed, incomplete, and invalid-JSON AI responses fail safely without saving broken data | 8,872 ms | PASS |
| 4 | HTTP 500 (with fake secret/stack trace scrubbed), HTTP 429 rate limit, and network disconnection | 12,849 ms | PASS |
| 5 | Repeated submission blocked while analysis is in flight (deterministic gate) | 10,133 ms | PASS |
| 6 | Duplicate brief IDs and nested item IDs deduplicated and isolated | 9,805 ms | PASS |
| 7 | Corrupted, non-array, invalid-title, and oversized (>2 MB) `localStorage` recovery + unexpected reload | 27,206 ms | PASS |
| 8 | XSS payloads, malicious URLs, Unicode, and bidi characters render and export safely to PDF | 5,998 ms | PASS |
| 9 | Real backend API headers, 404 JSON, zero secrets/keys/stack traces in JS bundles/responses/storage, zero CSP violations | 6,790 ms | PASS |

---

## 4. Not Covered by Automated Tests
- Real external cloud deployment behind a production TLS proxy (not performed in this task).
- Full interactive visual rendering check of non-Latin-1 scripts inside an external PDF viewer (jsPDF WinAnsi Helvetica limitation documented).
- Multi-instance live Redis cluster failover test (covered via shared custom `Store` unit test and URL validation tests only).
