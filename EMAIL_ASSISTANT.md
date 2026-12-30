# BriefReady — Client Email Assistant

This document covers the Gmail and Outlook integration: architecture, OAuth setup, environment variables, Vercel deployment, testing, security, and honest limitations.

> **Verification status:** all OAuth, Gmail, Microsoft Graph, AI, and send flows are tested with **mocks** only. They have **not** been verified against real Gmail or Microsoft Outlook accounts yet. See [Manual verification with real accounts](#manual-verification-with-real-accounts).

---

## 1. Architecture

### 1.1 Stateless sessions (no database, no Redis)

The assistant is built for Vercel serverless functions without adding any paid infrastructure:

| Data | Where it lives | Protection |
| --- | --- | --- |
| OAuth state + PKCE verifier | Cookie `br_email_state` (10 min, `Path=/api/email`) | AES-256-GCM encrypted, HttpOnly, Secure in production, SameSite=Lax |
| Provider tokens + account email | Cookie `br_email_gmail` / `br_email_outlook` (30 days) | AES-256-GCM encrypted, HttpOnly, Secure in production, SameSite=Lax |
| Recent send keys (duplicate-send log) | Cookie `br_email_sends` (24 hours, last 30 entries) | Encrypted, HttpOnly |
| AI provider key | Server environment variable | Server only, never sent to the browser |

- Any serverless instance can handle any request (connect, callback, list, read, analyze, draft, send) because all state travels in encrypted cookies.
- No process-local memory is required for OAuth state or tokens. A small in-memory set only blocks two simultaneous sends from the same browser tab while a request is in flight.
- Tokens are encrypted with a key derived from `EMAIL_TOKEN_SECRET` using scrypt + AES-256-GCM (authenticated encryption, random IV). Tampered, expired, or foreign-key cookies are rejected.
- Large Outlook tokens are split across chunked cookies (`br_email_outlook`, `br_email_outlook_1`, … up to 6 chunks) and read back transparently.

### 1.2 Durable shared storage (not added — decision note)

Cookies cover the current requirement without a database. If you later want server-side sessions (for example to list connected accounts across devices, or to read tokens from a server job), the smallest suitable options are:

| Option | Free tier | Notes |
| --- | --- | --- |
| **Upstash Redis** (or Vercel Marketplace Redis) | ~10,000 commands/day, 256 MB | Smallest fit: one `SET`/`GET` per request, TTL for sessions. Works with the existing `REDIS_URL` variable. |
| **Vercel Blob / KV** | Limited free allowance | Simple key-value; fine for a few sessions per user. |
| **Neon / Vercel Postgres** | Free tier with storage limit | Use only if relational queries or audit history are needed. |

Expected cost at small scale: **$0** inside free tiers; pay-as-you-go beyond that (typically a few dollars per month). **None of these were added.** The app does not require them.

### 1.3 Provider interface

Both providers implement one interface (`email/types.ts` → `EmailProviderAdapter`):

- `buildAuthUrl` — authorization URL with state and PKCE challenge
- `exchangeCode` — code → tokens + account email
- `refreshTokens` — refresh an expired access token
- `revoke` — revoke / disconnect
- `listConversations` — recent conversations, search, pagination
- `getConversation` — one selected conversation with parsed messages
- `sendReply` — threaded reply send

Gmail lives in `email/providers/gmail.ts`; Outlook lives in `email/providers/outlook.ts`.

### 1.4 API routes (`/api/email`)

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/status` | Which providers are configured, connected, and which account email is connected. Also reports AI availability. |
| `GET` | `/:provider/connect` | Starts OAuth. Sets encrypted state cookie and redirects to the provider. |
| `GET` | `/:provider/callback` | Validates state, exchanges the code (with PKCE verifier), stores encrypted tokens, redirects back to `/?email=connected` or `/?email=error&reason=…`. |
| `POST` | `/:provider/disconnect` | Revokes the token (Gmail) and clears the encrypted cookie + send log. Requires allowed `Origin`. |
| `GET` | `/:provider/conversations?q=&pageToken=` | Lists 10 (Gmail) or 20 (Outlook) recent conversations, grouped by thread. |
| `GET` | `/:provider/conversations/:id` | Reads one conversation (up to 50 messages, 20,000 characters per message). |
| `POST` | `/analyze` | Sends the selected conversation + active brief to Gemini; returns the structured comparison. |
| `POST` | `/draft-reply` | Generates an editable reply draft for a chosen goal. |
| `POST` | `/send` | Sends a reply **only** when `confirmed: true` and a fresh `idempotencyKey` are present. |

`provider` is `gmail` or `outlook`.

---

## 2. Permissions and data access

### Gmail scopes

- `openid`, `email` — identify the connected account.
- `https://www.googleapis.com/auth/gmail.readonly` — list threads and read the selected conversation.
- `https://www.googleapis.com/auth/gmail.send` — send replies only.

No `gmail.modify`, no delete, no full-mailbox access beyond the search/list you trigger.

### Microsoft Graph delegated scopes

- `offline_access`, `openid`, `email` — refresh tokens and account identity.
- `User.Read` — read the account email.
- `Mail.ReadWrite` — read the selected conversation and create the threaded reply draft.
- `Mail.Send` — send the confirmed reply.

### Behaviour

- BriefReady reads mail **only** for a search or conversation you explicitly open. There is no background sync, polling, or inbox mirroring.
- Only thread metadata is fetched for the visible list; full bodies are fetched for the one conversation you select.
- Attachments are **never** downloaded, decoded, or executed. Only `text/plain` and `text/html` body parts are read; HTML is converted to plain text on the server.
- Email content is sent to Gemini only for the selected conversation when you click **Analyze** or **Draft reply**.

---

## 3. Environment variables

Add these to `.env` locally and to Vercel Project Settings → Environment Variables (Production) for the deployment.

| Variable | Required | Description |
| --- | --- | --- |
| `EMAIL_TOKEN_SECRET` | Yes, when Gmail or Outlook is configured | Random secret, 32+ characters. Encrypts session cookies. Generate: `openssl rand -base64 48`. Changing it disconnects all email sessions. |
| `GOOGLE_CLIENT_ID` | For Gmail | Google OAuth Web client ID. |
| `GOOGLE_CLIENT_SECRET` | For Gmail | Google OAuth Web client secret. |
| `MICROSOFT_CLIENT_ID` | For Outlook | Microsoft Entra application (client) ID. |
| `MICROSOFT_CLIENT_SECRET` | For Outlook | Microsoft Entra client secret **value**. |
| `MICROSOFT_TENANT_ID` | Optional | `common` (default), `organizations`, `consumers`, or a tenant GUID. |
| `APP_URL` | Strongly recommended in production | Public base URL. Callback URLs are built from it. If unset, BriefReady derives the base URL from the request host. |
| `GEMINI_API_KEY` | For AI features | Same key as the analyzer. |

Validation rules (enforced at production startup and reported by `/api/email/status`):

- Client ID and secret must be set together for each provider.
- `EMAIL_TOKEN_SECRET` must be at least 32 characters when a provider is configured.
- `MICROSOFT_TENANT_ID` must be `common`, `organizations`, `consumers`, or a GUID.

Error messages never echo secret values.

---

## 4. Google Cloud configuration (Gmail)

1. Open [Google Cloud Console](https://console.cloud.google.com/) and select or create a project.
2. **APIs & Services → Library**: enable **Gmail API**.
3. **APIs & Services → OAuth consent screen**:
   - User type: **External** (or Internal for a Workspace organization).
   - Add scopes: `openid`, `email`, `.../auth/gmail.readonly`, `.../auth/gmail.send`.
   - While the app is in **Testing**, add each Gmail account you will connect under **Test users**. Testing-mode refresh tokens for external apps expire after 7 days. For long-lived connections, publish the app (or use an Internal app).
4. **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   - Application type: **Web application**.
   - Authorized redirect URIs (must match exactly):
     - Production: `https://<your-domain>/api/email/gmail/callback` (for example `https://briefready-tan-theta.vercel.app/api/email/gmail/callback`)
     - Local dev: `http://localhost:3000/api/email/gmail/callback`
5. Copy the client ID and client secret into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
6. Set `APP_URL` to the same origin used in the redirect URI.

---

## 5. Microsoft Entra configuration (Outlook)

1. Open [Microsoft Entra admin center](https://entra.microsoft.com/) → **Applications → App registrations → New registration**.
2. **Supported account types**:
   - Choose **Accounts in any organizational directory and personal Microsoft accounts** if you use `MICROSOFT_TENANT_ID=common`.
   - Choose single/multi-tenant only if you restrict to a tenant (set `MICROSOFT_TENANT_ID` to that tenant GUID).
3. **Redirect URI**: platform **Web**, value:
   - Production: `https://<your-domain>/api/email/outlook/callback`
   - Local dev: `http://localhost:3000/api/email/outlook/callback`
4. **Certificates & secrets → Client secrets → New client secret**. Copy the secret **value** (not the secret ID) into `MICROSOFT_CLIENT_SECRET`. Copy the **Application (client) ID** into `MICROSOFT_CLIENT_ID`.
5. **API permissions → Add a permission → Microsoft Graph → Delegated permissions**: `openid`, `email`, `offline_access`, `User.Read`, `Mail.ReadWrite`, `Mail.Send`. Some tenants require an administrator to **Grant admin consent** for these permissions.
6. Set `MICROSOFT_TENANT_ID` (`common` by default) and `APP_URL`.

Note: Microsoft has no per-token delegation revoke endpoint for public clients. **Disconnect** deletes BriefReady's encrypted copy of the tokens immediately. To revoke the app's access server-side, the user can remove BriefReady under Microsoft account → Privacy → Apps and services, or an admin can revoke sessions.

---

## 6. Vercel deployment

The repository already contains the Vercel configuration:

- `vercel.json` — Vite build plus `node scripts/build-api.mjs`, rewrites `/api/:path*`, `/health`, and `/ready` to the function `api/index.js`.
- `api-src/index.ts` — serverless entry that calls `createApp()`.
- `scripts/build-api.mjs` — esbuild bundle (ESM, all dependencies inlined except `vite`).
- `api/index.js` — the built function, committed so Vercel finds it before the build runs.

Steps to deploy the email assistant:

1. **Add environment variables** in Vercel → Project → Settings → Environment Variables (Production):
   `EMAIL_TOKEN_SECRET` (generate with `openssl rand -base64 48`), `GEMINI_API_KEY`, `APP_URL=https://<your-domain>`, and the Google / Microsoft client ID and secret values. Saving variables does not redeploy existing deployments — trigger a new deployment after adding them.
2. **Register the exact callback URLs** with Google and Microsoft (sections 4 and 5).
3. **Redeploy**. A push to `main` deploys automatically (the project is connected to the GitHub repository). For manual deploys, run `npm run build && npm run build:api` locally before `vercel --prod` so the committed `api/index.js` matches the source.
4. **Check**:
   - `GET https://<your-domain>/api/email/status` → `"configured": true` and `"gmail": { "configured": true }` / `"outlook": { "configured": true }`.
   - Open the site → **Email** tab → **Connect Gmail** / **Connect Outlook**, approve consent, and confirm the account shows as connected.
5. **Serverless notes**
   - OAuth state, tokens, and the send log are in cookies, so callbacks work on any instance even across cold starts.
   - Cookies are set with `Secure` in production; the site must be served over HTTPS (Vercel domain is HTTPS).
   - Vercel Hobby functions have a 60-second limit. Email AI calls use a 25-second timeout (plus one provider retry margin) so requests fit comfortably. If you raise `REQUEST_TIMEOUT_MS` above 28s, keep AI calls below the platform limit.
   - Rate limits use the existing in-memory store per instance unless `REDIS_URL` is configured; the limits are intentionally generous (60 reads, 20 AI calls, 10 sends per 15 minutes per IP).
6. **After changing server code**, run `npm run build:api` and commit the regenerated `api/index.js` so git deploys include the new backend.

---

## 7. Security controls

| Control | Implementation |
| --- | --- |
| OAuth CSRF / state | Random 256-bit `state` bound to an encrypted HttpOnly cookie; constant-time comparison; provider binding; 10-minute expiry; cookie cleared on every callback attempt. |
| PKCE | S256 code challenge for both Google and Microsoft; verifier stored only in the encrypted state cookie. |
| Token encryption at rest | AES-256-GCM with scrypt-derived key from `EMAIL_TOKEN_SECRET`; random 96-bit IV; AAD-bound; expiry checked on decrypt. |
| Session handling | HttpOnly, Secure (production), SameSite=Lax cookies; `Path=/api/email` for the state cookie; 30-day token session. |
| CSRF on API calls | Global origin allowlist on `/api`; email POST routes additionally require an `Origin` header that matches an allowed origin or the request host. |
| Authorization | Every mail API call uses the caller's own token cookie. Conversation and message ids are validated before use; sending verifies the target message belongs to the chosen conversation. No endpoint accepts arbitrary provider URLs. |
| Input validation | Zod strict schemas on analyze / draft / send; email address validation; CR/LF header stripping; reply body length limits; search length limit; page token validation. |
| Rate limiting | Existing `/api` limiter plus email-specific limiters (read 60, AI 20, send 10 per 15 min per IP). |
| Safe HTML rendering | Server converts email HTML to plain text (strips `script`, `style`, `head`, tags, comments; decodes entities; strips control and bidi characters). The client renders text only via React text nodes. No `dangerouslySetInnerHTML`. |
| MIME size limits | Max 200 parts, 4 MB base64 per part, recursion depth 12, 50 messages per conversation, 20,000 characters per message body, 300-character snippets. |
| Prompt injection | Email thread, brief, analysis, and notes are wrapped in random per-request boundary tags. System instructions forbid following instructions inside email content and forbid revealing secrets or system prompts. All model output is schema-validated; every quote is verified verbatim against the real message text and unverified findings are dropped. |
| Arbitrary URL fetching | All provider URLs are fixed constants, except Microsoft Graph `@odata.nextLink`, which must be `https://graph.microsoft.com/v1.0/...`. Links inside email bodies are never fetched. |
| Attachments | Never downloaded, decoded, or executed; attachment parts are skipped during MIME parsing. |
| Secrets | Token values live only in HttpOnly encrypted cookies. API keys stay server-side. Error responses use fixed messages and error codes; logs contain only provider names, HTTP statuses, and error codes. |
| Duplicate send | The browser disables sending while in flight; the server requires `confirmed: true` and a 16–128 character idempotency key, records the key hash in the encrypted send-log cookie, and rejects repeats with `duplicate_send`. |

Security findings from the implementation review (fixed before completion):

- **Email HTML spacing artifact** — inline tags originally left doubled spaces and a space before punctuation after HTML→text conversion. Fixed by normalising whitespace in `htmlToPlainText`.
- **Refresh-token requirement** — a provider response without a refresh token would create a session that silently dies. Fixed: the callback now asks the user to retry instead of storing a half-working session.
- **Large provider tokens** — Outlook tokens can exceed one cookie. Fixed with chunked encrypted cookies.

---

## 8. Testing

Run the email test suite:

```bash
./node_modules/.bin/tsx --test server.email.test.ts
```

Or run everything:

```bash
npm test
```

`server.email.test.ts` uses Node's test runner and a mocked `fetch` for Google, Microsoft, and Graph, plus a mocked AI generator. It covers:

- Gmail OAuth (PKCE challenge/verifier, scopes, state cookie encryption, state mismatch/missing/expired, provider error, external `returnTo`).
- Outlook OAuth (tenant URL, scopes, PKCE, code exchange, account lookup).
- Token refresh (near-expiry refresh, cookie update, retention of refresh token, `invalid_grant` clears the session and returns `reauth_required`).
- Token revocation / disconnect (Google revoke call, cookie clearing, origin requirement).
- Unauthorized access (missing, tampered, expired, foreign-key cookies).
- Gmail listing (search, metadata headers, pagination token, overlong search and page tokens).
- Gmail conversation reading (multipart MIME, attachment skipping, HTML fallback sanitization, 404 mapping, invalid id).
- Microsoft Graph listing (conversation grouping, search without `$orderby`, nextLink handling, hostile nextLink rejection) and reading (HTML body decoding, OData filter validation, invalid id).
- Sending approval (missing `confirmed`, `confirmed: false`, missing/foreign `Origin`, valid send, duplicate key, new key for a second send, invalid recipient/subject/body/reference, unexpected fields).
- Outlook sending (createReply comment, subject patch, draft send, duplicate key).
- AI analysis (quote verification and fabrication removal, untrusted boundary wrapping, prompt-injection text kept inside boundaries, system rules present, 503 without AI, 502 on malformed output, strict input validation, unauthenticated request).
- Reply generation (draft fields, recipient selection, goal validation, empty draft rejection, origin requirement).
- Production cookies (`Secure`, `HttpOnly`, `SameSite=Lax`, `APP_URL` redirect URI).
- Large-token cookie chunking round trip.

### Manual verification with real accounts

Not yet performed. To verify with real accounts:

1. Configure Google Cloud and Microsoft Entra as in sections 4 and 5, using a test account you own.
2. Set the environment variables locally (`.env`) with `APP_URL=http://localhost:3000` and run `npm run dev`.
3. Open the **Email** tab, connect Gmail, and confirm the account email appears.
4. Load recent conversations, search for a known thread, open it, and confirm sender, recipients, subject, date, and body text are correct.
5. Click **Analyze against brief** and check that each quote appears in the actual email.
6. Click **Draft reply**, edit the draft, open **Review and send…**, and confirm once. Check the sent item in Gmail (same thread) and Outlook (same conversation).
7. Disconnect and confirm `/api/email/status` reports `connected: false`.

Record the result of each step; do not mark the integration "verified" until this pass is done.

---

## 9. Known limitations

- **Real providers not yet verified.** Automated tests use mocks only.
- **No attachments.** Attachment parts are skipped, and drafts never include attachments.
- **Plain-text rendering only.** HTML email is shown as converted text; formatting, images, and layout are not preserved. Composed replies are plain text.
- **Conversation size limits.** Up to 50 messages and 20,000 characters per message; longer conversations are trimmed and flagged in the UI.
- **Gmail listing cost.** Gmail's thread list only returns ids, so each visible conversation needs one metadata request (10 per page).
- **Outlook paging is by message.** A page can split one conversation across pages when an inbox is busy; messages are grouped per page.
- **Outlook visible threads.** The Outlook list reads the **Inbox** folder only.
- **Microsoft server-side revoke.** Disconnect clears BriefReady's tokens. Microsoft does not offer a per-token delegation revoke endpoint for public clients; users can remove the app in their Microsoft account settings.
- **Google testing-mode tokens.** Apps in Testing status with External user type get refresh tokens that expire after 7 days; publish the app for long-lived connections.
- **Per-browser sessions.** Tokens live in encrypted cookies, so each browser connects separately. Clearing cookies disconnects the account. There is no server-side session list.
- **No shared storage.** If you need server-side sessions or cross-device connection state, an option from section 1.2 is required (not added).
- **AI commitments.** The drafting prompt forbids inventing prices, deadlines, promises, or technical commitments, and quotes are verified. A model can still phrase something imperfectly; the user must review and confirm before sending. Sending never happens automatically.
- **Plain text replies only for Gmail.** Gmail replies are sent as `text/plain`; HTML signatures are not generated.
- **No draft persistence.** Drafts live only in the open page; reloading clears an unsent draft.
- **Duplicate-send window.** The send log keeps the last 30 confirmation keys for 24 hours in an encrypted cookie. Clearing cookies removes that history (the button is also disabled while a send is in flight).
