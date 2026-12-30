# BriefReady — Production Deployment Guide

This guide covers deploying BriefReady as a single Node.js service with no database, no mandatory Redis instance, and no paid third-party services beyond your Gemini API key.

> **Important:** A live external cloud deployment was **not** executed during automated hardening. Verify every checklist step below in your target hosting environment before routing production traffic.

---

## 1. Architecture Overview

- **Runtime:** Node.js 22+ serving both the Express API (`/api/*`, `/health`, `/ready`) and the compiled static React SPA (`dist/`).
- **Persistence:** Client-side `localStorage` only (saved briefs never leave the browser unless the user pastes text for `/api/analyze`).
- **Rate Limiting:** In-memory per-process store by default (suitable for a single instance). Optional Redis store via `REDIS_URL` for multi-instance deployments.
- **No Source Maps:** Production Vite builds emit `sourcemap: false`, and the server explicitly blocks `.map`, dotfiles, and repository/server files with `404`.

---

## 2. Environment Variables

Copy `.env.example` as a reference and configure variables in your hosting platform's secret manager. Never commit a `.env` file or prefix server secrets with `VITE_`.

### Required for Live AI Analysis

| Variable | Required | Description |
| --- | --- | --- |
| `GEMINI_API_KEY` | Yes (for live `/api/analyze`) | Server-side API key for the Gemini Interactions API. If unset, `GET /ready` returns `503` and `POST /api/analyze` returns `503`. |
| `NODE_ENV` | Yes | Must be `production`. Enables strict startup config validation, HSTS, strict CSP, and static `dist/` serving (disables Vite dev middleware). |

### Optional Runtime & Security Configuration

| Variable | Default | Validation / Allowed Values |
| --- | --- | --- |
| `REQUIRE_GEMINI_API_KEY` | `"false"` | `"true"` or `"false"`. Set to `"true"` in live deployments to fail startup immediately if `GEMINI_API_KEY` is missing. |
| `PORT` | `"3000"` | Integer `1–65535`. HTTP listen port bound to `0.0.0.0`. |
| `TRUST_PROXY` | `"1"` | Non-negative integer hop count (`0–10`), `"loopback"`, or `"false"`. Wildcard `"true"` is rejected in production. Set `"1"` behind one reverse proxy/load balancer, or `"false"` when exposed directly. |
| `APP_URL` | `""` | Public `http://` or `https://` base URL added to the CORS allowlist (e.g., `https://briefready.example.com`). |
| `ALLOWED_ORIGINS` | `""` | Comma-separated extra approved `http://` or `https://` origins for CORS. Wildcard `"*"` is rejected in production. |
| `RATE_LIMIT_MAX` | `"60"` | Integer `1–100000`. Max requests per 15-minute window across `/api/*` per IP. |
| `ANALYZE_RATE_LIMIT_MAX` | `"15"` | Integer `1–100000`. Max `POST /api/analyze` requests per 15-minute window per IP. |
| `REQUEST_TIMEOUT_MS` | `"28000"` | Integer `1000–120000`. Server-side timeout for each upstream AI call (ms). |
| `SHUTDOWN_TIMEOUT_MS` | `"10000"` | Integer `500–120000`. Max drain period on `SIGTERM`/`SIGINT` before force-closing remaining connections (ms). |
| `REDIS_URL` | `""` | Optional `redis://` or `rediss://` URL for shared rate limiting across multiple instances. Invalid URLs or schemes fail startup in production. |
| `REQUIRE_SHARED_RATE_LIMIT` | `"false"` | `"true"` or `"false"`. Set to `"true"` in multi-instance production to fail startup if `REDIS_URL` is absent. |

### Email Assistant (optional — Gmail / Outlook)

The client email assistant is optional. Leave these empty to disable it. See [`EMAIL_ASSISTANT.md`](EMAIL_ASSISTANT.md) for Google Cloud and Microsoft Entra setup, redirect URIs, and Vercel notes.

| Variable | Required | Description |
| --- | --- | --- |
| `EMAIL_TOKEN_SECRET` | When Gmail or Outlook is configured | Random secret, 32+ characters. Encrypts OAuth state and provider token cookies (AES-256-GCM). Generate with `openssl rand -base64 48`. |
| `GOOGLE_CLIENT_ID` | For Gmail | Google OAuth Web client ID. |
| `GOOGLE_CLIENT_SECRET` | For Gmail | Google OAuth Web client secret. |
| `MICROSOFT_CLIENT_ID` | For Outlook | Microsoft Entra application (client) ID. |
| `MICROSOFT_CLIENT_SECRET` | For Outlook | Microsoft Entra client secret value. |
| `MICROSOFT_TENANT_ID` | Optional | `common` (default), `organizations`, `consumers`, or a tenant GUID. |
| `APP_URL` | Recommended | Public base URL used to build OAuth redirect URLs (`<APP_URL>/api/email/<provider>/callback`). |

Production startup fails fast (without echoing secret values) when a provider has only an ID or only a secret, or when `EMAIL_TOKEN_SECRET` is shorter than 32 characters. No database or Redis is needed: OAuth state, tokens, and the duplicate-send log are stored in encrypted HttpOnly cookies.

> **Development-only settings:** `DISABLE_HMR` and Vite middleware are never loaded when `NODE_ENV=production`. If `dist/index.html` is missing when `NODE_ENV=production`, startup fails immediately.

---

## 3. Build and Start Commands

Install dependencies with the frozen Bun lockfile:

```bash
bun install --frozen-lockfile
```

Run verification checks:

```bash
npm run lint
npm test
npm run audit:prod
npm run audit
```

Build the production frontend bundle (`dist/`):

```bash
npm run build
```

Start the production server:

```bash
NODE_ENV=production npm start
```

> **Node.js startup note:** `package.json` uses `"start": "node server.ts"` (requires Node.js 22+ native TypeScript type stripping). If your host uses an older Node.js version or encounters import issues, start with `NODE_ENV=production ./node_modules/.bin/tsx server.ts`.

---

## 4. Health and Readiness Checks

Both endpoints sit outside `/api` rate limiting, return `Cache-Control: no-store`, accept only `GET`/`HEAD` (`405` on other methods), and expose no secrets, environment values, versions, or stack traces.

| Endpoint | Purpose | Healthy Response | Unhealthy Response |
| --- | --- | --- | --- |
| `GET /health` | Process liveness probe | `200 OK` `{ "status": "ok" }` | Non-200 / unreachable (process down) |
| `GET /ready` | Traffic readiness probe | `200 OK` `{ "status": "ready" }` | `503 Service Unavailable` `{ "status": "not_ready" }` when shutting down, `GEMINI_API_KEY` is missing, or `dist/index.html` is absent |

Recommended orchestrator probe settings:
- **Liveness probe:** `GET /health`, interval `15s`, timeout `3s`, failure threshold `3`.
- **Readiness probe:** `GET /ready`, interval `10s`, timeout `3s`, failure threshold `2`.
- **Termination grace period:** Set higher than `SHUTDOWN_TIMEOUT_MS` (e.g., `15s`–`20s` when `SHUTDOWN_TIMEOUT_MS=10000`).

---

## 5. Graceful Shutdown and Server Limits

On `SIGTERM` or `SIGINT`:
1. The server immediately flips readiness (`GET /ready`) to `503` `{ "status": "not_ready" }` and rejects new `POST /api/analyze` requests with `503` and `Connection: close`.
2. Idle keep-alive sockets are closed and the HTTP listener stops accepting new connections.
3. Active in-flight requests are allowed to finish up to `SHUTDOWN_TIMEOUT_MS`.
4. Cleanup hooks close any active Vite (dev) or Redis connections, and the process exits `0` (or exits `1` after force-closing remaining hung connections if the drain timeout expires).

Built-in HTTP and API limits:
- `server.headersTimeout = 10000` ms, `server.keepAliveTimeout = 5000` ms, `server.requestTimeout = 35000` ms.
- JSON body limit `64kb` with `strict: true` and `inflate: false`.
- Upstream AI call timeout (`REQUEST_TIMEOUT_MS`, default `28000` ms) with `AbortSignal` propagation on timeout and client disconnect.
- Per-process concurrency cap (`10` active `/api/analyze` requests; excess requests receive `503`).
- Rate limiting on `/api/*` (`60` / 15m) and `/api/analyze` (`15` / 15m) per IP.

---

## 6. Deployment Security Checklist

- **HTTPS Termination:** Terminate TLS at your reverse proxy or load balancer (nginx, Caddy, Cloud Run, etc.) and forward `X-Forwarded-Proto` and `X-Forwarded-Host`. In production, Express emits `Strict-Transport-Security: max-age=31536000; includeSubDomains`.
- **Trusted Proxy:** Set `TRUST_PROXY` to match the exact number of reverse proxies in front of Node.js (usually `"1"`). Do not use `"true"`.
- **Headers & CSP:** Helmet enforces strict CSP (`default-src 'self'`, `script-src 'self'`, `object-src 'none'`, `frame-ancestors 'self'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and removes `X-Powered-By`. (`frameguard` is disabled in favor of CSP `frame-ancestors 'self'`; if an embedded preview on a different origin requires framing, adjust `frame-ancestors` explicitly at your reverse proxy or Helmet config.)
- **CORS:** Same-origin requests matching `Host` / `X-Forwarded-Host` are allowed. Cross-origin API calls are rejected with `403` unless explicitly listed in `APP_URL` or `ALLOWED_ORIGINS`.
- **Sensitive Files:** Dotfiles (`/.env`, `/.git/*`), `.map` files, `/server.ts`, `/package.json`, `/bun.lock`, `/tsconfig.json`, `/vite.config.ts`, `/node_modules/*`, `/e2e/*`, and non-asset `/src/*` paths return `404`. Missing `/assets/*` files also return `404` instead of falling back to `index.html`.
- **No Debug Endpoints:** Only `/health`, `/ready`, `POST /api/analyze`, and compiled SPA assets are exposed.

---

## 7. Hosting on the Existing Setup (Single-Instance Reverse Proxy / Container)

1. Provision a single Node.js 22 container/instance behind your existing HTTPS reverse proxy (e.g., nginx or managed container ingress).
2. Configure environment variables (`NODE_ENV=production`, `GEMINI_API_KEY`, `REQUIRE_GEMINI_API_KEY=true`, `APP_URL`, `TRUST_PROXY=1`). Leave `REDIS_URL` empty and `REQUIRE_SHARED_RATE_LIMIT=false` for single-instance hosting.
3. Run `bun install --frozen-lockfile && npm run build`.
4. Start the process with `NODE_ENV=production npm start` (or `./node_modules/.bin/tsx server.ts`).
5. Point reverse-proxy health checks at `GET /health` and readiness/load-balancer checks at `GET /ready`.
6. Verify after startup:
   - `curl -i https://<your-domain>/health` returns `200` `{ "status": "ok" }`.
   - `curl -i https://<your-domain>/ready` returns `200` `{ "status": "ready" }`.
   - `curl -i https://<your-domain>/.env` and `curl -i https://<your-domain>/server.ts` return `404`.
   - `curl -sI https://<your-domain>/` includes `Strict-Transport-Security`, `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, and no `X-Powered-By`.

---

## 8. Rollback Procedure

Because BriefReady has no server-side database or schema migrations, rollbacks are stateless and fast:

1. Re-deploy the previous known-good build artifact or container image tag (keeping the same `GEMINI_API_KEY` and runtime env vars).
2. If deploying directly from source, rebuild from the previous known-good commit:
   ```bash
   bun install --frozen-lockfile
   npm run build
   ```
3. Restart the service cleanly (`SIGTERM` drains active requests within `SHUTDOWN_TIMEOUT_MS`).
4. Confirm `GET /health` returns `200`, `GET /ready` returns `200`, and `GET /` serves the previous hashed asset bundle (`Cache-Control: no-cache` on `index.html` ensures returning browsers fetch the updated bundle immediately).
5. If an incident involved an exposed `GEMINI_API_KEY`, rotate the key in your provider console, update `GEMINI_API_KEY` in the host secret manager, and restart the server.

---

## 9. Deploying to Vercel (with the Email Assistant)

The repository ships `vercel.json`, `api-src/index.ts`, `scripts/build-api.mjs`, and the prebuilt `api/index.js`.

1. Project Settings → Environment Variables (Production): add `GEMINI_API_KEY`, `APP_URL=https://<your-domain>`, and the email assistant variables from section 2.
2. Register the exact redirect URIs with Google and Microsoft: `https://<your-domain>/api/email/gmail/callback` and `https://<your-domain>/api/email/outlook/callback`.
3. Push to `main` (the Vercel project is connected to the GitHub repository), or run `npm run build && npm run build:api` locally before `vercel --prod`.
4. After any server-side code change, run `npm run build:api` and commit `api/index.js` so git-triggered deploys include the new backend.
5. Verify: `GET /api/email/status` reports the configured providers, then connect an account from the **Email** tab.

Email assistant functions use a 25-second AI timeout to stay inside the Vercel Hobby 60-second function limit. See [`EMAIL_ASSISTANT.md`](EMAIL_ASSISTANT.md) section 6 for details.
