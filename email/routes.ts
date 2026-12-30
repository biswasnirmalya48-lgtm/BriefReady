// Express routes for the BriefReady client email assistant.
// Stateless by design: OAuth state, encrypted provider tokens and the recent
// send log live in HttpOnly encrypted cookies, so any serverless instance can
// handle any request (no database or Redis required).

import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { stripControlChars } from '../src/lib/briefSchema.ts';
import {
  analyzeEmailConversation,
  briefContextSchema,
  generateReplyDraft,
  replyGoalSchema,
  type AiGenerate,
  type EmailAnalysis,
} from './ai.ts';
import type { EmailConfig, OAuthClientConfig, OutlookClientConfig } from './config.ts';
import { decryptPayload, encryptPayload, randomToken, safeEqual, sha256Base64Url } from './crypto.ts';
import {
  EMAIL_LIMITS,
  normalizeEmailAddress,
  sanitizeHeaderValue,
  truncateText,
} from './mime.ts';
import { createGmailAdapter } from './providers/gmail.ts';
import { createOutlookAdapter } from './providers/outlook.ts';
import {
  EMAIL_PROVIDER_IDS,
  ProviderAuthError,
  ProviderInputError,
  ProviderRequestError,
  type EmailProviderAdapter,
  type EmailProviderId,
  type FetchLike,
  type StoredTokens,
} from './types.ts';

export const EMAIL_COOKIES = {
  state: 'br_email_state',
  tokens: (provider: EmailProviderId) => (provider === 'gmail' ? 'br_email_gmail' : 'br_email_outlook'),
  sends: 'br_email_sends',
};

const STATE_COOKIE_PATH = '/api/email';
const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const STATE_MAX_AGE_MS = 10 * 60 * 1000;
const SEND_LOG_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const SEND_LOG_MAX_ENTRIES = 30;
const CHUNK_SIZE = 3500;
const MAX_CHUNKS = 6;
const REFRESH_MARGIN_MS = 60 * 1000;

const EMAIL_READ_RATE_LIMIT = 60;
const EMAIL_AI_RATE_LIMIT = 20;
const EMAIL_SEND_RATE_LIMIT = 10;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;

export interface EmailRouterDeps {
  /** Runtime config, or null when the email assistant is not configured. */
  config: EmailConfig | null;
  isProduction: boolean;
  /** Extra allowed origins (already includes APP_URL and ALLOWED_ORIGINS). */
  allowedOrigins: Set<string>;
  /** Same-origin check that also understands reverse-proxy host headers. */
  isOriginAllowed: (origin: string, req: Request) => boolean;
  fetchImpl?: FetchLike;
  generate?: AiGenerate | null;
  rateLimitStoreFactory?: (prefix: string) => import('express-rate-limit').Store;
  logger?: Pick<Console, 'warn' | 'error'>;
  now?: () => number;
  providerTimeoutMs?: number;
}

/* -------------------------------------------------------------------------- */
/* Cookie helpers                                                             */
/* -------------------------------------------------------------------------- */

function parseCookies(header: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (typeof header !== 'string' || header.length === 0) return result;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    const raw = part.slice(index + 1).trim();
    if (!name) continue;
    try {
      result[name] = decodeURIComponent(raw);
    } catch {
      result[name] = raw;
    }
  }
  return result;
}

interface CookieWriter {
  set(name: string, value: string, maxAgeMs: number, path: string): void;
  clear(name: string, path: string): void;
  read(name: string): string | null;
}

function createCookieWriter(req: Request, res: Response, isProduction: boolean): CookieWriter {
  const baseOptions = (path: string) => ({
    httpOnly: true,
    secure: isProduction,
    sameSite: 'lax' as const,
    path,
  });
  const cookies = parseCookies(req.headers.cookie);
  return {
    set(name, value, maxAgeMs, path) {
      const chunks: string[] = [];
      for (let i = 0; i < value.length; i += CHUNK_SIZE) chunks.push(value.slice(i, i + CHUNK_SIZE));
      if (chunks.length === 0) chunks.push('');
      if (chunks.length > MAX_CHUNKS) {
        throw new Error('cookie_too_large');
      }
      const options = { ...baseOptions(path), maxAge: maxAgeMs };
      res.cookie(name, chunks[0], options);
      for (let i = 1; i < MAX_CHUNKS; i++) {
        if (i < chunks.length) {
          res.cookie(`${name}_${i}`, chunks[i], options);
        } else {
          res.clearCookie(`${name}_${i}`, baseOptions(path));
        }
      }
    },
    clear(name, path) {
      res.clearCookie(name, baseOptions(path));
      for (let i = 1; i < MAX_CHUNKS; i++) {
        res.clearCookie(`${name}_${i}`, baseOptions(path));
      }
    },
    read(name) {
      const first = cookies[name];
      if (first === undefined) return null;
      let value = first;
      for (let i = 1; i < MAX_CHUNKS; i++) {
        const part = cookies[`${name}_${i}`];
        if (part === undefined) break;
        value += part;
      }
      return value;
    },
  };
}

/* -------------------------------------------------------------------------- */
/* Typed cookie payloads                                                      */
/* -------------------------------------------------------------------------- */

interface StatePayload {
  state: string;
  verifier: string;
  provider: EmailProviderId;
  returnTo: string;
  exp: number;
}

interface TokenCookiePayload extends StoredTokens {
  v: 1;
  exp: number;
}

interface SendLogPayload {
  entries: { k: string; at: number; provider: EmailProviderId }[];
  exp: number;
}

function safeReturnTo(raw: unknown): string {
  if (typeof raw !== 'string') return '/';
  const trimmed = raw.trim();
  if (trimmed !== '/' && (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\'))) return '/';
  if (trimmed.length > 200 || /[\r\n\u0000]/.test(trimmed)) return '/';
  return trimmed;
}

function parseProvider(raw: unknown): EmailProviderId | null {
  return typeof raw === 'string' && (EMAIL_PROVIDER_IDS as string[]).includes(raw) ? (raw as EmailProviderId) : null;
}

function extractEmailFromHeader(header: string): string | null {
  const direct = normalizeEmailAddress(header);
  if (direct) return direct;
  const match = /<([^<>\s]+@[^<>\s]+)>/.exec(header);
  if (match) return normalizeEmailAddress(match[1]);
  const bare = /[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+/.exec(header);
  return bare ? normalizeEmailAddress(bare[0]) : null;
}

/* -------------------------------------------------------------------------- */
/* Request schemas                                                            */
/* -------------------------------------------------------------------------- */

const providerField = z.enum(['gmail', 'outlook']);
const conversationIdField = z.string().trim().min(1).max(EMAIL_LIMITS.maxConversationIdChars);

const analyzeBodySchema = z
  .object({
    provider: providerField,
    conversationId: conversationIdField,
    brief: briefContextSchema.nullable().optional(),
  })
  .strict();

const draftReplyBodySchema = z
  .object({
    provider: providerField,
    conversationId: conversationIdField,
    goal: replyGoalSchema,
    brief: briefContextSchema.nullable().optional(),
    analysis: z.unknown().optional(),
    instructions: z.string().max(1000).optional(),
  })
  .strict();

const sendBodySchema = z
  .object({
    provider: providerField,
    conversationId: conversationIdField,
    replyToMessageId: z.string().trim().min(1).max(300),
    to: z.string().trim().min(3).max(254),
    subject: z.string().trim().min(1).max(300),
    body: z.string().min(1).max(EMAIL_LIMITS.maxReplyBodyChars),
    idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,128}$/, 'Invalid confirmation key.'),
    confirmed: z.literal(true, { error: 'Explicit confirmation is required before sending.' }),
  })
  .strict();

/* -------------------------------------------------------------------------- */
/* Router                                                                     */
/* -------------------------------------------------------------------------- */

export function createEmailRouter(deps: EmailRouterDeps): express.Router {
  const router = express.Router();
  const logger = deps.logger ?? console;
  const now = deps.now ?? (() => Date.now());
  const isProduction = deps.isProduction;
  const fetchImpl: FetchLike = deps.fetchImpl ?? ((url, init) => fetch(url, init));
  const config = deps.config;
  const tokenSecret = config && config.tokenSecret.length >= 32 ? config.tokenSecret : '';

  const adapters: Record<EmailProviderId, EmailProviderAdapter | null> = {
    gmail: config?.gmail ? createGmailAdapter(config.gmail as OAuthClientConfig, { fetch: fetchImpl, timeoutMs: deps.providerTimeoutMs }) : null,
    outlook: config?.outlook ? createOutlookAdapter(config.outlook as OutlookClientConfig, { fetch: fetchImpl, timeoutMs: deps.providerTimeoutMs }) : null,
  };

  // Keys used only for hashing idempotency keys in the send log.
  const inflightSends = new Set<string>();

  const makeLimiter = (prefix: string, limit: number) =>
    rateLimit({
      identifier: `email-${prefix}`,
      windowMs: RATE_LIMIT_WINDOW_MS,
      limit,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      passOnStoreError: false,
      store: deps.rateLimitStoreFactory?.(`rl:email:${prefix}:`),
      message: { error: 'Too many email assistant requests. Please wait a moment and try again.' },
    });

  const readLimiter = makeLimiter('read', EMAIL_READ_RATE_LIMIT);
  const aiLimiter = makeLimiter('ai', EMAIL_AI_RATE_LIMIT);
  const sendLimiter = makeLimiter('send', EMAIL_SEND_RATE_LIMIT);

  const cookiesOf = (req: Request, res: Response) => createCookieWriter(req, res, isProduction);

  const readTokens = (cookies: CookieWriter, provider: EmailProviderId): StoredTokens | null => {
    if (!tokenSecret) return null;
    const payload = decryptPayload<TokenCookiePayload>(cookies.read(EMAIL_COOKIES.tokens(provider)), tokenSecret, now());
    if (!payload || payload.v !== 1) return null;
    if (typeof payload.accessToken !== 'string' || !payload.accessToken) return null;
    if (payload.exp <= now()) return null;
    return {
      accessToken: payload.accessToken,
      refreshToken: typeof payload.refreshToken === 'string' ? payload.refreshToken : null,
      expiresAt: typeof payload.expiresAt === 'number' ? payload.expiresAt : 0,
      email: typeof payload.email === 'string' ? payload.email : '',
      scope: typeof payload.scope === 'string' ? payload.scope : undefined,
      connectedAt: typeof payload.connectedAt === 'number' ? payload.connectedAt : now(),
    };
  };

  const writeTokens = (cookies: CookieWriter, provider: EmailProviderId, tokens: StoredTokens): void => {
    const payload: TokenCookiePayload = { ...tokens, v: 1, exp: now() + SESSION_MAX_AGE_MS };
    cookies.set(EMAIL_COOKIES.tokens(provider), encryptPayload(payload, tokenSecret), SESSION_MAX_AGE_MS, '/');
  };

  const clearTokens = (cookies: CookieWriter, provider: EmailProviderId): void => {
    cookies.clear(EMAIL_COOKIES.tokens(provider), '/');
  };

  const baseUrlFor = (req: Request): string => {
    if (config?.appUrl) return config.appUrl;
    const host = req.get('host') ?? '';
    if (!/^[A-Za-z0-9.-]+(:\d{1,5})?$/.test(host)) {
      throw new Error('invalid_host');
    }
    const forwardedProto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim().toLowerCase();
    const proto = forwardedProto === 'https' || req.protocol === 'https' ? 'https' : 'http';
    return `${proto}://${host}`;
  };

  const redirectToApp = (res: Response, returnTo: string, params: Record<string, string>): void => {
    const search = new URLSearchParams(params);
    const safe = safeReturnTo(returnTo);
    const joiner = safe.includes('?') ? '&' : '?';
    res.redirect(302, `${safe}${joiner}${search.toString()}`);
  };

  const sendError = (res: Response, status: number, error: string, code?: string, extra?: Record<string, unknown>): void => {
    res.status(status).json({ error, ...(code ? { code } : {}), ...(extra ?? {}) });
  };

  // All JSON responses from this router must never be cached.
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  // CSRF: state-changing email requests must come from an allowed browser origin.
  router.use((req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
      next();
      return;
    }
    const origin = req.headers.origin;
    if (!origin || !deps.isOriginAllowed(origin, req)) {
      sendError(res, 403, 'Request origin is not allowed.', 'origin_not_allowed');
      return;
    }
    next();
  });

  /* ------------------------------ status ---------------------------------- */

  router.get('/status', (req, res) => {
    const cookies = cookiesOf(req, res);
    const providers = EMAIL_PROVIDER_IDS.reduce(
      (acc, provider) => {
        const adapter = adapters[provider];
        const configured = Boolean(adapter && tokenSecret);
        const tokens = configured ? readTokens(cookies, provider) : null;
        acc[provider] = {
          configured,
          connected: Boolean(tokens),
          email: tokens?.email ?? null,
        };
        return acc;
      },
      {} as Record<EmailProviderId, { configured: boolean; connected: boolean; email: string | null }>,
    );
    res.status(200).json({
      configured: Boolean(config && tokenSecret && (adapters.gmail || adapters.outlook)),
      appUrlConfigured: Boolean(config?.appUrl),
      aiConfigured: Boolean(deps.generate),
      providers,
    });
  });

  /* ------------------------------ connect --------------------------------- */

  router.get('/:provider/connect', (req, res) => {
    const provider = parseProvider(req.params.provider);
    if (!provider) {
      sendError(res, 404, 'Email provider not found.', 'unknown_provider');
      return;
    }
    const adapter = adapters[provider];
    if (!adapter || !config || !tokenSecret) {
      sendError(res, 503, `The ${provider === 'gmail' ? 'Gmail' : 'Outlook'} connection is not configured on this server.`, 'not_configured');
      return;
    }
    try {
      const baseUrl = baseUrlFor(req);
      const redirectUri = `${baseUrl}/api/email/${provider}/callback`;
      const state = randomToken(32);
      const verifier = randomToken(48);
      const challenge = sha256Base64Url(verifier);
      const returnTo = safeReturnTo(req.query.returnTo);
      const payload: StatePayload = { state, verifier, provider, returnTo, exp: now() + STATE_MAX_AGE_MS };
      const cookies = cookiesOf(req, res);
      cookies.set(EMAIL_COOKIES.state, encryptPayload(payload, tokenSecret), STATE_MAX_AGE_MS, STATE_COOKIE_PATH);
      const authUrl = adapter.buildAuthUrl({ state, codeChallenge: challenge, redirectUri });
      res.redirect(302, authUrl);
    } catch {
      sendError(res, 500, 'Could not start the email authorization.', 'connect_failed');
    }
  });

  /* ------------------------------ callback -------------------------------- */

  router.get('/:provider/callback', async (req, res) => {
    const provider = parseProvider(req.params.provider);
    const cookies = cookiesOf(req, res);
    const rawStateCookie = cookies.read(EMAIL_COOKIES.state);
    cookies.clear(EMAIL_COOKIES.state, STATE_COOKIE_PATH);

    if (!provider) {
      sendError(res, 404, 'Email provider not found.', 'unknown_provider');
      return;
    }
    const fallbackResult = (reason: string) => redirectToApp(res, '/', { email: 'error', provider, reason });

    const providerError = typeof req.query.error === 'string' ? req.query.error : '';
    if (providerError) {
      fallbackResult(providerError === 'access_denied' ? 'access_denied' : 'provider_denied');
      return;
    }

    const adapter = adapters[provider];
    if (!adapter || !config || !tokenSecret) {
      fallbackResult('not_configured');
      return;
    }

    const statePayload = tokenSecret ? decryptPayload<StatePayload>(rawStateCookie, tokenSecret, now()) : null;
    const queryState = typeof req.query.state === 'string' ? req.query.state : '';
    const code = typeof req.query.code === 'string' ? req.query.code : '';

    if (
      !statePayload ||
      statePayload.provider !== provider ||
      !queryState ||
      !safeEqual(statePayload.state, queryState) ||
      typeof code !== 'string' ||
      code.length === 0 ||
      code.length > 2048
    ) {
      fallbackResult('invalid_state');
      return;
    }

    try {
      const redirectUri = `${baseUrlFor(req)}/api/email/${provider}/callback`;
      const tokens = await adapter.exchangeCode({ code, codeVerifier: statePayload.verifier, redirectUri });
      if (!tokens.refreshToken) {
        // Without a refresh token the session would silently expire; ask the user to retry.
        redirectToApp(res, statePayload.returnTo, { email: 'error', provider, reason: 'no_refresh_token' });
        return;
      }
      writeTokens(cookies, provider, tokens);
      redirectToApp(res, statePayload.returnTo, { email: 'connected', provider });
    } catch (error) {
      const codeName =
        error instanceof ProviderRequestError && error.code === 'provider_timeout' ? 'provider_timeout' : 'exchange_failed';
      if (!(error instanceof ProviderRequestError) || error.status >= 500) {
        logger.warn(`BriefReady email callback failed (${provider}): ${error instanceof Error ? error.name : 'unknown'}`);
      }
      fallbackResult(codeName);
    }
  });

  /* ------------------------------ disconnect ------------------------------ */

  router.post('/:provider/disconnect', async (req, res) => {
    const provider = parseProvider(req.params.provider);
    if (!provider) {
      sendError(res, 404, 'Email provider not found.', 'unknown_provider');
      return;
    }
    const cookies = cookiesOf(req, res);
    const tokens = readTokens(cookies, provider);
    const adapter = adapters[provider];
    if (tokens && adapter) {
      try {
        await adapter.revoke(tokens);
      } catch (error) {
        logger.warn(`BriefReady email revoke failed (${provider}): ${error instanceof Error ? error.name : 'unknown'}`);
      }
    }
    clearTokens(cookies, provider);

    // Remove send-log entries for this provider so a reconnect starts clean.
    if (tokenSecret) {
      const log = decryptPayload<SendLogPayload>(cookies.read(EMAIL_COOKIES.sends), tokenSecret, now());
      if (log) {
        const entries = log.entries.filter((entry) => entry.provider !== provider);
        if (entries.length === 0) cookies.clear(EMAIL_COOKIES.sends, '/');
        else cookies.set(EMAIL_COOKIES.sends, encryptPayload({ entries, exp: now() + SEND_LOG_MAX_AGE_MS }, tokenSecret), SEND_LOG_MAX_AGE_MS, '/');
      }
    }

    res.status(200).json({ ok: true, provider, disconnected: true });
  });

  /* ------------------------------ helper: authorized provider call -------- */

  type AuthorizedHandler<T> = (tokens: StoredTokens, adapter: EmailProviderAdapter) => Promise<T>;

  const withTokens = async <T>(
    req: Request,
    res: Response,
    provider: EmailProviderId,
    handler: AuthorizedHandler<T>,
  ): Promise<void> => {
    const adapter = adapters[provider];
    const cookies = cookiesOf(req, res);
    if (!adapter || !config || !tokenSecret) {
      sendError(res, 503, `The ${provider === 'gmail' ? 'Gmail' : 'Outlook'} connection is not configured on this server.`, 'not_configured');
      return;
    }
    let tokens = readTokens(cookies, provider);
    if (!tokens) {
      sendError(res, 401, 'Connect this email account before continuing.', 'not_connected');
      return;
    }

    let refreshed = false;
    const refresh = async (): Promise<StoredTokens | null> => {
      if (!tokens || !tokens.refreshToken || refreshed) return null;
      try {
        const next = await adapter.refreshTokens(tokens);
        writeTokens(cookies, provider, next);
        tokens = next;
        refreshed = true;
        return next;
      } catch (error) {
        if (error instanceof ProviderAuthError || (error instanceof ProviderRequestError && (error.status === 400 || error.status === 401))) {
          clearTokens(cookies, provider);
          sendError(res, 401, 'Your email connection has expired or was revoked. Please reconnect.', 'reauth_required', { reconnect: true });
          return null;
        }
        throw error;
      }
    };

    try {
      if (tokens.expiresAt - now() < REFRESH_MARGIN_MS) {
        const next = await refresh();
        if (!next) {
          if (!res.headersSent) {
            sendError(res, 401, 'Your email connection has expired. Please reconnect.', 'reauth_required', { reconnect: true });
          }
          return;
        }
      }

      try {
        const result = await handler(tokens, adapter);
        res.status(200).json(result);
      } catch (error) {
        if (error instanceof ProviderAuthError && !refreshed) {
          const next = await refresh();
          if (!next) return;
          const result = await handler(tokens!, adapter);
          res.status(200).json(result);
          return;
        }
        throw error;
      }
    } catch (error) {
      if (res.headersSent) return;
      if (error instanceof ProviderAuthError) {
        clearTokens(cookies, provider);
        sendError(res, 401, 'Your email connection has expired or was revoked. Please reconnect.', 'reauth_required', { reconnect: true });
        return;
      }
      if (error instanceof ProviderInputError) {
        sendError(res, 400, error.message, error.code);
        return;
      }
      if (error instanceof ProviderRequestError) {
        if (error.status === 404) {
          sendError(res, 404, 'The conversation could not be found in this mailbox.', 'not_found');
          return;
        }
        logger.warn(`BriefReady email provider error (${provider}): status=${error.status} code=${error.code}`);
        const message =
          error.code === 'provider_timeout'
            ? 'The email provider did not respond in time. Please try again.'
            : 'The email provider request failed. Please try again.';
        sendError(res, 502, message, error.code);
        return;
      }
      logger.error(`BriefReady email route error (${provider}): ${error instanceof Error ? error.name : 'unknown'}`);
      sendError(res, 500, 'An unexpected error occurred while contacting the email provider.', 'internal_error');
    }
  };

  /* ------------------------------ conversations --------------------------- */

  router.get('/:provider/conversations', readLimiter, async (req, res) => {
    const provider = parseProvider(req.params.provider);
    if (!provider) {
      sendError(res, 404, 'Email provider not found.', 'unknown_provider');
      return;
    }
    const rawQuery = typeof req.query.q === 'string' ? req.query.q : '';
    const query = sanitizeHeaderValue(rawQuery, EMAIL_LIMITS.maxSearchChars);
    if (rawQuery.trim().length > EMAIL_LIMITS.maxSearchChars) {
      sendError(res, 400, `Search text is too long. Keep it under ${EMAIL_LIMITS.maxSearchChars} characters.`, 'invalid_query');
      return;
    }
    const rawPageToken = typeof req.query.pageToken === 'string' ? req.query.pageToken : undefined;
    if (rawPageToken && rawPageToken.length > EMAIL_LIMITS.maxPageTokenChars) {
      sendError(res, 400, 'Invalid page token.', 'invalid_page_token');
      return;
    }

    await withTokens(req, res, provider, async (tokens, adapter) => {
      const result = await adapter.listConversations(tokens, {
        query,
        pageToken: rawPageToken,
        pageSize: provider === 'gmail' ? 10 : 20,
      });
      return { provider, conversations: result.conversations, nextPageToken: result.nextPageToken };
    });
  });

  router.get('/:provider/conversations/:id', readLimiter, async (req, res) => {
    const provider = parseProvider(req.params.provider);
    if (!provider) {
      sendError(res, 404, 'Email provider not found.', 'unknown_provider');
      return;
    }
    const conversationId = typeof req.params.id === 'string' ? req.params.id : '';
    if (!conversationId || conversationId.length > EMAIL_LIMITS.maxConversationIdChars) {
      sendError(res, 400, 'Invalid conversation id.', 'invalid_id');
      return;
    }
    await withTokens(req, res, provider, async (tokens, adapter) => {
      const conversation = await adapter.getConversation(tokens, conversationId);
      return { conversation };
    });
  });

  /* ------------------------------ AI analysis ----------------------------- */

  router.post('/analyze', aiLimiter, async (req, res) => {
    const parsed = analyzeBodySchema.safeParse(req.body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      sendError(res, 400, issue?.code === 'unrecognized_keys' ? 'Request body contains unexpected fields.' : issue?.message || 'Invalid analysis request.', 'invalid_request');
      return;
    }
    if (!deps.generate) {
      sendError(res, 503, 'The AI analysis service is not configured on this server.', 'ai_unavailable');
      return;
    }
    const generate = deps.generate;
    const { provider, conversationId, brief } = parsed.data;

    await withTokens(req, res, provider, async (tokens, adapter) => {
      const detail = await adapter.getConversation(tokens, conversationId);
      let analysis: EmailAnalysis;
      try {
        analysis = await analyzeEmailConversation({ generate, detail, brief: brief ?? null });
      } catch (error) {
        if (error instanceof ProviderAuthError) throw error;
        throw new ProviderRequestError(502, aiFailureMessage(error), 'ai_failed');
      }
      return {
        provider,
        analysis,
        reference: {
          conversationId: detail.id,
          subject: detail.subject,
          accountEmail: detail.accountEmail,
          participants: detail.participants,
          messageCount: detail.messages.length,
          truncated: detail.truncated,
        },
      };
    });
  });

  /* ------------------------------ draft reply ----------------------------- */

  router.post('/draft-reply', aiLimiter, async (req, res) => {
    const parsed = draftReplyBodySchema.safeParse(req.body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      sendError(res, 400, issue?.code === 'unrecognized_keys' ? 'Request body contains unexpected fields.' : issue?.message || 'Invalid draft request.', 'invalid_request');
      return;
    }
    if (!deps.generate) {
      sendError(res, 503, 'The AI analysis service is not configured on this server.', 'ai_unavailable');
      return;
    }
    const generate = deps.generate;
    const { provider, conversationId, goal, brief, instructions } = parsed.data;
    let analysis: EmailAnalysis | null = null;
    if (parsed.data.analysis !== undefined && parsed.data.analysis !== null) {
      // Only a bounded JSON copy of the analysis is forwarded to the model as context.
      analysis = sanitizeIncomingAnalysis(parsed.data.analysis);
    }

    await withTokens(req, res, provider, async (tokens, adapter) => {
      const detail = await adapter.getConversation(tokens, conversationId);
      let draft: { subject: string; body: string };
      try {
        draft = await generateReplyDraft({ generate, detail, analysis, brief: brief ?? null, goal, instructions });
      } catch (error) {
        if (error instanceof ProviderAuthError) throw error;
        throw new ProviderRequestError(502, aiFailureMessage(error), 'ai_failed');
      }

      // Determine the reply recipient from the last message not sent by this account.
      const ownEmail = tokens.email.toLowerCase();
      const candidates = [...detail.messages].reverse();
      const target =
        candidates.find((message) => extractEmailFromHeader(message.from)?.toLowerCase() !== ownEmail) ?? candidates[0];
      const to = target ? extractEmailFromHeader(target.from) : null;

      return {
        provider,
        draft: { ...draft, to },
        reference: {
          conversationId: detail.id,
          subject: detail.subject,
          accountEmail: detail.accountEmail,
          replyToMessageId: target?.id ?? detail.messages[detail.messages.length - 1]?.id ?? '',
          replyToFrom: target?.from ?? '',
          replyToDate: target?.date ?? '',
          messageCount: detail.messages.length,
        },
      };
    });
  });

  /* ------------------------------ send (explicit approval) ---------------- */

  router.post('/send', sendLimiter, async (req, res) => {
    const parsed = sendBodySchema.safeParse(req.body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const message =
        issue?.code === 'unrecognized_keys'
          ? 'Request body contains unexpected fields.'
          : issue?.path[0] === 'confirmed'
            ? 'Explicit confirmation is required before sending.'
            : issue?.message || 'Invalid send request.';
      sendError(res, 400, message, 'invalid_request');
      return;
    }
    const data = parsed.data;
    const to = normalizeEmailAddress(data.to);
    if (!to) {
      sendError(res, 400, 'The recipient email address is not valid.', 'invalid_recipient');
      return;
    }
    const subject = sanitizeHeaderValue(data.subject, EMAIL_LIMITS.maxSubjectChars);
    if (!subject) {
      sendError(res, 400, 'The email subject is required.', 'invalid_subject');
      return;
    }
    const body = stripControlChars(data.body, true).replace(/\r\n?/g, '\n').trim();
    if (!body || body.length > EMAIL_LIMITS.maxReplyBodyChars) {
      sendError(res, 400, 'The reply body is empty or too long.', 'invalid_body');
      return;
    }

    const cookies = cookiesOf(req, res);
    const keyHash = sha256Base64Url(data.idempotencyKey).slice(0, 24);

    await withTokens(req, res, data.provider, async (tokens, adapter) => {
      // Duplicate-send prevention: the same confirmation key cannot send twice.
      const log = tokenSecret ? decryptPayload<SendLogPayload>(cookies.read(EMAIL_COOKIES.sends), tokenSecret, now()) : null;
      const entries = log?.entries ?? [];
      if (entries.some((entry) => entry.k === keyHash)) {
        throw new ProviderInputError('This reply was already sent. Check your mailbox before sending again.', 'duplicate_send');
      }
      const inflightKey = `${sha256Base64Url(tokens.email + ':' + keyHash).slice(0, 24)}`;
      if (inflightSends.has(inflightKey)) {
        throw new ProviderInputError('This reply is already being sent. Please wait.', 'duplicate_send');
      }
      inflightSends.add(inflightKey);
      try {
        // Confirm the message belongs to the chosen conversation before replying.
        const detail = await adapter.getConversation(tokens, data.conversationId);
        const target = detail.messages.find((message) => message.id === data.replyToMessageId);
        if (!target) {
          throw new ProviderInputError('The selected conversation no longer contains that message.', 'invalid_reference');
        }
        const result = await adapter.sendReply(tokens, {
          conversationId: detail.id,
          replyToMessageId: target.id,
          replyToMessageIdHeader: target.messageIdHeader,
          threadId: target.threadId ?? detail.id,
          to,
          subject,
          body,
        });

        const nextEntries = [
          ...entries.filter((entry) => entry.k !== keyHash),
          { k: keyHash, at: now(), provider: data.provider },
        ].slice(-SEND_LOG_MAX_ENTRIES);
        cookies.set(
          EMAIL_COOKIES.sends,
          encryptPayload({ entries: nextEntries, exp: now() + SEND_LOG_MAX_AGE_MS } satisfies SendLogPayload, tokenSecret),
          SEND_LOG_MAX_AGE_MS,
          '/',
        );

        return {
          ok: true,
          provider: data.provider,
          sent: {
            id: result.id,
            to,
            subject,
            conversationId: detail.id,
            sentAt: new Date(now()).toISOString(),
          },
        };
      } finally {
        inflightSends.delete(inflightKey);
      }
    });
  });

  /* ------------------------------ fallback -------------------------------- */

  router.use((_req, res) => {
    sendError(res, 404, 'Email assistant endpoint not found.', 'not_found');
  });

  router.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    logger.error(`BriefReady email router error: ${err instanceof Error ? err.name : 'unknown'}`);
    sendError(res, 500, 'An unexpected error occurred in the email assistant.', 'internal_error');
  });

  return router;
}

function aiFailureMessage(error: unknown): string {
  if (error instanceof ProviderAuthError) return 'Your email connection expired. Please reconnect.';
  const message = error instanceof Error ? error.message : '';
  if (/timed out|timeout/i.test(message)) return 'The AI request timed out. Please try again.';
  return 'The AI could not complete this request. Please try again.';
}

// Validates the analysis object sent back by the client before it is given to Gemini as context.
function sanitizeIncomingAnalysis(raw: unknown): EmailAnalysis | null {
  if (!raw || typeof raw !== 'object') return null;
  try {
    const serialized = JSON.stringify(raw);
    if (serialized.length > 60000) return null;
    return JSON.parse(serialized) as EmailAnalysis;
  } catch {
    return null;
  }
}

// Re-export helper for tests and documentation.
export { truncateText };
