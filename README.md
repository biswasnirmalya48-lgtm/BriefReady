# BriefReady

**Clarity before the first line of code.**

BriefReady turns a raw client request (chat, email, or note) into a structured, evidence-backed project brief. It separates **confirmed**, **unclear**, and **missing** details, links every quote to the real source words, and writes the questions you should ask the client next.

It also includes an optional **client email assistant** for Gmail and Outlook: connect an account, open one conversation, compare it with your brief using Gemini, draft a reply, and send it only after you confirm.

Live site: https://briefready-tan-theta.vercel.app

## Status

| Part | State |
| --- | --- |
| Request analyzer and workbench | Live |
| Saved briefs and PDF export | Live (saved in this browser only) |
| Email assistant (Gmail / Outlook) | Implemented and tested with mocks. **Not enabled in production.** Real accounts are not verified yet. |

Read [Email assistant status and limits](#email-assistant-status-and-limits) before you turn on live sending.

## Features

- **Request analyzer** — turns pasted text into a structured brief: confirmed requirements, unclear points, missing information, deliverables, assumptions, and client questions. Each finding must quote the source text verbatim. Contradictions are flagged.
- **Editable workbench** — review, rename, tick, edit, add, or remove requirements, deliverables, and questions.
- **Saved briefs** — kept in this browser only (`localStorage`). Copy as text or export to PDF.
- **Client email assistant** (optional):
  - Connect Gmail (Google OAuth 2.0) or Outlook (Microsoft identity platform + Graph). Both use PKCE and encrypted token cookies.
  - Search and page through inbox conversations on demand. No background sync or inbox mirroring.
  - Read one selected conversation. HTML email is converted to plain text on the server and shown as text. Attachments are never downloaded.
  - Compare the conversation with the active brief using Gemini. Every quote must match real message text, or the finding is dropped.
  - Draft a reply (clarify, confirm, scope change, assets, timeline, budget, next steps), edit it, then review and confirm before send.
  - Send only after explicit confirmation. The server rejects requests that are not confirmed.

## Tech stack

- **Backend:** Node.js 22+, Express 4, TypeScript, Zod, Helmet, express-rate-limit (optional Redis store), `@google/genai`.
- **Frontend:** React 19, Vite 8, Tailwind CSS 4, Framer Motion, lucide-react, jsPDF.
- **Deployment:** Vercel (static `dist/` plus one serverless function `api/index.js`), or any Node host.

## Quick start

```bash
bun install            # or npm install
cp .env.example .env   # add GEMINI_API_KEY; email settings are optional
npm run dev            # http://localhost:3000
```

Production-style local run:

```bash
npm run build
npm run build:api
NODE_ENV=production node server.ts
```

## Environment variables

See [`.env.example`](.env.example) for every variable.

| Variable | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | Server-side Gemini key. Required for live analysis and email AI. Never sent to the browser. |
| `APP_URL` | Public base URL (for example `https://briefready-tan-theta.vercel.app`). Strongly recommended for OAuth redirect URLs. |
| `EMAIL_TOKEN_SECRET` | Random secret (32+ characters) that encrypts email session cookies. Generate with `openssl rand -base64 48`. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google OAuth client for Gmail. |
| `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` | Microsoft Entra app registration for Outlook. |
| `MICROSOFT_TENANT_ID` | Optional. `common` (default), `organizations`, `consumers`, or a tenant GUID. |

Deployment and OAuth setup steps are in [`EMAIL_ASSISTANT.md`](EMAIL_ASSISTANT.md).

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the dev server (Vite middleware + Express). |
| `npm run build` | Build the frontend into `dist/`. |
| `npm run build:api` | Bundle the Express app into the Vercel function `api/index.js`. Run after a server-side change. |
| `npm run lint` | TypeScript typecheck (`tsc --noEmit`). |
| `npm test` | Automated tests: security, AI reliability, deployment, email assistant, brief schema, frontend security. |
| `npm run test:e2e` | Browser end-to-end tests (Playwright). |

## Email assistant status and limits

The email assistant is off until you set its environment variables in Vercel. The live deployment does not have them yet, so `/api/email/*` returns 503.

An independent security audit found no critical vulnerability. It also found these points to fix before live sending with real client mailboxes:

- **Duplicate-send is not a hard guarantee.** The send log lives in the browser's encrypted cookie and the in-flight guard is per server instance. A duplicate can slip through when two requests hit two instances at the same time, or when a response is lost after the provider already sent the email. A shared atomic store (for example Upstash Redis or Vercel KV, free tier) is the smallest reliable fix. It is not installed.
- **Large tokens can overflow cookies.** Token cookies can reach about 21 KB in total. Serverless request headers are capped near 16 KB. Add a total size cap or move tokens to server storage.
- **AI verifies quotes, not claims.** The quote next to a finding is checked against the message text. The claim beside it, and promises or prices in a draft, are not checked. Always review before you send.
- **Real accounts are not tested.** All provider flows use mocks. Run the manual checklist in [`EMAIL_ASSISTANT.md`](EMAIL_ASSISTANT.md#manual-verification-with-real-accounts) before you enable sending.
- **Gmail scopes need verification for public use.** `gmail.readonly` and `gmail.send` are restricted scopes. Apps in Testing mode have a 100-user cap and 7-day refresh tokens.

Other limits: no attachments, plain-text reading and replies, Inbox only for Outlook, no draft persistence, and per-browser sessions. The full list is in [`EMAIL_ASSISTANT.md`](EMAIL_ASSISTANT.md#9-known-limitations).

## Security summary

- Strict CSP (`script-src 'self'`), HSTS in production, `nosniff`, and `no-store` on API responses from the Node server. On Vercel, static HTML currently receives HSTS only; add CSP headers in `vercel.json` for full coverage.
- Origin checks on every mutating `/api/*` request. Email POST routes also require an allowed `Origin` header.
- OAuth state is a random 256-bit value in an encrypted, HttpOnly, SameSite=Lax cookie. PKCE (S256) is used for both providers.
- Provider tokens use AES-256-GCM in HttpOnly cookies (chunked for large tokens). No database is used.
- Email content is treated as untrusted input for Gemini: random boundary tags, prompt-injection rules, and server-side quote checks against real message text.
- Email HTML becomes plain text on the server and renders as text only. No `dangerouslySetInnerHTML`.
- Size limits on MIME parts, messages, bodies, search text, and page tokens. Microsoft Graph next-links are host-validated.
- Global rate limits; email routes have separate limits for reads, AI, and sends.

See [`SECURITY_REVIEW.md`](SECURITY_REVIEW.md) for the full review.

## Documentation

- [`EMAIL_ASSISTANT.md`](EMAIL_ASSISTANT.md) — email assistant design, OAuth setup (Google Cloud, Microsoft Entra), Vercel steps, tests, limits.
- [`DEPLOYMENT.md`](DEPLOYMENT.md) — production deployment guide.
- [`SECURITY_REVIEW.md`](SECURITY_REVIEW.md) — security findings and recommendations.
- [`AI_EVALUATION.md`](AI_EVALUATION.md) — Gemini evaluation notes.
- [`RELEASE_READINESS.md`](RELEASE_READINESS.md) — release checklist.
- [`TEST_REPORT.md`](TEST_REPORT.md) — test results.

## License

[MIT](LICENSE) © 2026 Nirmalya Biswas
