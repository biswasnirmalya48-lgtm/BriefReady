import type { OAuthClientConfig } from '../config.ts';
import { formEncode, requestJson } from '../http.ts';
import {
  EMAIL_LIMITS,
  assertGmailId,
  assertGmailPageToken,
  buildGmailRawMessage,
  extractGmailPayloadText,
  getGmailHeader,
  sanitizeBodyText,
  sanitizeHeaderValue,
  truncateText,
  type GmailPayloadPart,
} from '../mime.ts';
import {
  ProviderAuthError,
  ProviderInputError,
  ProviderRequestError,
  type ConversationDetail,
  type ConversationSummary,
  type EmailMessage,
  type EmailProviderAdapter,
  type FetchLike,
  type ListConversationsOptions,
  type ListConversationsResult,
  type ReplyInput,
  type SendResult,
  type StoredTokens,
} from '../types.ts';

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const GOOGLE_USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';
const GMAIL_API = 'https://gmail.googleapis.com/gmail/v1/users/me';

// Minimum scopes: account identity, read mail, send replies. No modify/delete scope.
export const GMAIL_SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
];

interface GmailThreadListResponse {
  threads?: { id?: string }[];
  nextPageToken?: string;
}

interface GmailMessageResource {
  id?: string;
  threadId?: string;
  snippet?: string;
  internalDate?: string;
  payload?: GmailPayloadPart;
}

interface GmailThreadResource {
  id?: string;
  snippet?: string;
  messages?: GmailMessageResource[];
}

interface GoogleTokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
}

function toIsoDate(dateHeader: string, internalDate?: string): string {
  const parsedHeader = Date.parse(dateHeader);
  if (Number.isFinite(parsedHeader)) return new Date(parsedHeader).toISOString();
  if (internalDate && /^\d{10,16}$/.test(internalDate)) {
    const ms = Number(internalDate);
    if (Number.isFinite(ms)) return new Date(ms).toISOString();
  }
  return '';
}

function toStoredTokens(token: GoogleTokenResponse, email: string, previousRefresh?: string | null): StoredTokens {
  if (!token.access_token || typeof token.access_token !== 'string') {
    throw new ProviderRequestError(502, 'The email provider did not return an access token.', 'missing_token');
  }
  const expiresIn = typeof token.expires_in === 'number' && Number.isFinite(token.expires_in) ? token.expires_in : 3600;
  return {
    accessToken: token.access_token,
    refreshToken: token.refresh_token || previousRefresh || null,
    expiresAt: Date.now() + Math.max(60, expiresIn) * 1000,
    email,
    scope: typeof token.scope === 'string' ? token.scope : undefined,
    connectedAt: Date.now(),
  };
}

function parseGmailMessage(resource: GmailMessageResource, threadId?: string): EmailMessage {
  const payload = resource.payload;
  const headers = payload?.headers;
  const subject = sanitizeHeaderValue(getGmailHeader(headers, 'Subject'), EMAIL_LIMITS.maxSubjectChars) || '(No subject)';
  const from = sanitizeHeaderValue(getGmailHeader(headers, 'From'));
  const to = sanitizeHeaderValue(getGmailHeader(headers, 'To'));
  const cc = sanitizeHeaderValue(getGmailHeader(headers, 'Cc'));
  const date = toIsoDate(getGmailHeader(headers, 'Date'), resource.internalDate);
  const messageIdHeader = sanitizeHeaderValue(getGmailHeader(headers, 'Message-ID'), 998);
  const extracted = extractGmailPayloadText(payload);
  return {
    id: sanitizeHeaderValue(resource.id, 200) || 'unknown',
    from,
    to,
    cc,
    subject,
    date,
    text: extracted.text,
    truncated: extracted.truncated,
    messageIdHeader: messageIdHeader || undefined,
    threadId: threadId ?? resource.threadId,
  };
}

export function createGmailAdapter(
  config: OAuthClientConfig,
  deps: { fetch: FetchLike; timeoutMs?: number },
): EmailProviderAdapter {
  const fetchImpl = deps.fetch;
  const timeoutMs = deps.timeoutMs;

  const authorizedGet = (tokens: StoredTokens, url: string) =>
    requestJson(fetchImpl, url, { method: 'GET', headers: { Authorization: `Bearer ${tokens.accessToken}` } }, { timeoutMs });

  const tokenRequest = async (params: Record<string, string>, label: string): Promise<GoogleTokenResponse> => {
    const result = await requestJson(
      fetchImpl,
      GOOGLE_TOKEN_URL,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: formEncode(params),
      },
      { timeoutMs, label },
    );
    return (result.body ?? {}) as GoogleTokenResponse;
  };

  const adapter: EmailProviderAdapter = {
    id: 'gmail',
    scopes: GMAIL_SCOPES,

    buildAuthUrl({ state, codeChallenge, redirectUri }) {
      const params = new URLSearchParams({
        client_id: config.clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: GMAIL_SCOPES.join(' '),
        state,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
        access_type: 'offline',
        prompt: 'consent',
        include_granted_scopes: 'true',
      });
      return `${GOOGLE_AUTH_URL}?${params.toString()}`;
    },

    async exchangeCode({ code, codeVerifier, redirectUri }) {
      const token = await tokenRequest(
        {
          code,
          client_id: config.clientId,
          client_secret: config.clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
          code_verifier: codeVerifier,
        },
        'token_exchange',
      );
      if (!token.access_token) {
        throw new ProviderRequestError(502, 'The email provider did not return an access token.', 'missing_token');
      }
      let email = '';
      try {
        const profile = await requestJson(
          fetchImpl,
          GOOGLE_USERINFO_URL,
          { method: 'GET', headers: { Authorization: `Bearer ${token.access_token}` } },
          { timeoutMs },
        );
        const data = (profile.body ?? {}) as { email?: unknown };
        email = typeof data.email === 'string' ? sanitizeHeaderValue(data.email, 254) : '';
      } catch {
        email = '';
      }
      // Fall back to the Gmail profile endpoint when userinfo has no email.
      if (!email) {
        const profile = await requestJson(
          fetchImpl,
          `${GMAIL_API}/profile`,
          { method: 'GET', headers: { Authorization: `Bearer ${token.access_token}` } },
          { timeoutMs },
        );
        const data = (profile.body ?? {}) as { emailAddress?: unknown };
        email = typeof data.emailAddress === 'string' ? sanitizeHeaderValue(data.emailAddress, 254) : '';
      }
      return toStoredTokens(token, email || 'Google account');
    },

    async refreshTokens(tokens) {
      if (!tokens.refreshToken) throw new ProviderAuthError('No refresh token is available.');
      let token: GoogleTokenResponse;
      try {
        token = await tokenRequest(
          {
            refresh_token: tokens.refreshToken,
            client_id: config.clientId,
            client_secret: config.clientSecret,
            grant_type: 'refresh_token',
          },
          'token_refresh',
        );
      } catch (error) {
        if (error instanceof ProviderRequestError && (error.status === 400 || error.status === 401)) {
          throw new ProviderAuthError('The stored Gmail authorization is no longer valid.');
        }
        throw error;
      }
      const next = toStoredTokens(token, tokens.email, tokens.refreshToken);
      return { ...next, connectedAt: tokens.connectedAt, scope: next.scope ?? tokens.scope };
    },

    async revoke(tokens) {
      const token = tokens.refreshToken || tokens.accessToken;
      if (!token) return;
      try {
        await requestJson(
          fetchImpl,
          GOOGLE_REVOKE_URL,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: formEncode({ token }),
          },
          { timeoutMs },
        );
      } catch (error) {
        // A token that is already revoked returns 400 invalid_token; treat as disconnected.
        if (error instanceof ProviderAuthError) return;
        if (error instanceof ProviderRequestError && error.status === 400) return;
        throw error;
      }
    },

    async listConversations(tokens, options: ListConversationsOptions): Promise<ListConversationsResult> {
      const pageSize = Math.min(Math.max(1, options.pageSize), 10);
      const pageToken = assertGmailPageToken(options.pageToken);
      const params = new URLSearchParams({ maxResults: String(pageSize) });
      const query = sanitizeHeaderValue(options.query, EMAIL_LIMITS.maxSearchChars);
      if (query) params.set('q', query);
      if (pageToken) params.set('pageToken', pageToken);

      const list = await authorizedGet(tokens, `${GMAIL_API}/threads?${params.toString()}`);
      const listed = (list.body ?? {}) as GmailThreadListResponse;
      const ids = (Array.isArray(listed.threads) ? listed.threads : [])
        .map((thread) => (typeof thread?.id === 'string' ? thread.id : ''))
        .filter((id) => /^[A-Za-z0-9_-]{1,200}$/.test(id))
        .slice(0, pageSize);

      const conversations: ConversationSummary[] = [];
      for (const id of ids) {
        const metaParams = new URLSearchParams({ format: 'metadata' });
        for (const header of ['From', 'To', 'Subject', 'Date']) metaParams.append('metadataHeaders', header);
        let thread: GmailThreadResource;
        try {
          const detail = await authorizedGet(tokens, `${GMAIL_API}/threads/${encodeURIComponent(id)}?${metaParams.toString()}`);
          thread = (detail.body ?? {}) as GmailThreadResource;
        } catch (error) {
          if (error instanceof ProviderAuthError) throw error;
          if (error instanceof ProviderRequestError && error.status === 404) continue;
          throw error;
        }
        const messages = Array.isArray(thread.messages) ? thread.messages : [];
        const first = messages[0];
        const headers = first?.payload?.headers;
        const subject =
          sanitizeHeaderValue(getGmailHeader(headers, 'Subject'), EMAIL_LIMITS.maxSubjectChars) || '(No subject)';
        const snippet = truncateText(sanitizeBodyText(thread.snippet ?? '', EMAIL_LIMITS.maxSnippetChars).text, EMAIL_LIMITS.maxSnippetChars).text;
        conversations.push({
          id,
          subject,
          from: sanitizeHeaderValue(getGmailHeader(headers, 'From')),
          to: sanitizeHeaderValue(getGmailHeader(headers, 'To')),
          date: toIsoDate(getGmailHeader(headers, 'Date'), first?.internalDate),
          snippet,
          messageCount: messages.length,
        });
      }

      const nextPageToken =
        typeof listed.nextPageToken === 'string' && listed.nextPageToken.length <= 512 ? listed.nextPageToken : null;
      return { conversations, nextPageToken };
    },

    async getConversation(tokens, conversationId): Promise<ConversationDetail> {
      const id = assertGmailId(conversationId);
      const result = await authorizedGet(tokens, `${GMAIL_API}/threads/${encodeURIComponent(id)}?format=full`);
      const thread = (result.body ?? {}) as GmailThreadResource;
      const resources = Array.isArray(thread.messages) ? thread.messages : [];
      let truncated = resources.length > EMAIL_LIMITS.maxMessagesPerConversation;
      const messages = resources
        .slice(0, EMAIL_LIMITS.maxMessagesPerConversation)
        .map((resource) => parseGmailMessage(resource, id));
      if (messages.some((message) => message.truncated)) truncated = true;
      if (messages.length === 0) {
        throw new ProviderRequestError(404, 'Conversation not found.', 'not_found');
      }
      const participants = Array.from(
        new Set(
          messages
            .flatMap((message) => [message.from, message.to, message.cc])
            .map((value) => value.trim())
            .filter(Boolean),
        ),
      ).slice(0, 20);
      return {
        id,
        provider: 'gmail',
        accountEmail: tokens.email,
        subject: messages[0].subject,
        participants,
        messages,
        truncated,
      };
    },

    async sendReply(tokens, reply: ReplyInput): Promise<SendResult> {
      const raw = buildGmailRawMessage({
        to: reply.to,
        subject: reply.subject,
        body: reply.body,
        inReplyTo: reply.replyToMessageIdHeader,
        references: reply.replyToMessageIdHeader,
      });
      const body: Record<string, unknown> = { raw };
      if (reply.threadId) body.threadId = assertGmailId(reply.threadId, 'thread');
      const result = await requestJson(
        fetchImpl,
        `${GMAIL_API}/messages/send`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokens.accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
        { timeoutMs },
      );
      const data = (result.body ?? {}) as { id?: unknown };
      if (typeof data.id !== 'string' || !data.id) {
        throw new ProviderRequestError(502, 'The email provider did not confirm the sent message.', 'send_unconfirmed');
      }
      return { id: data.id };
    },
  };

  return adapter;
}

export function isGmailInputError(error: unknown): error is ProviderInputError {
  return error instanceof ProviderInputError;
}
