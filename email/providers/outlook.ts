import type { OutlookClientConfig } from '../config.ts';
import { formEncode, requestJson } from '../http.ts';
import {
  EMAIL_LIMITS,
  assertGraphConversationId,
  assertGraphNextLink,
  htmlToPlainText,
  sanitizeBodyText,
  sanitizeHeaderValue,
  truncateText,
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

const GRAPH_BASE = 'https://graph.microsoft.com/v1.0';

// Minimum delegated scopes: sign-in identity, read and write mail, send mail.
// offline_access is required to receive a refresh token.
export const OUTLOOK_SCOPES = [
  'offline_access',
  'openid',
  'email',
  'User.Read',
  'Mail.ReadWrite',
  'Mail.Send',
];

interface MsTokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
}

interface GraphEmailAddress {
  name?: string;
  address?: string;
}

interface GraphRecipient {
  emailAddress?: GraphEmailAddress;
}

interface GraphMessageResource {
  id?: string;
  conversationId?: string;
  subject?: string;
  from?: GraphRecipient;
  toRecipients?: GraphRecipient[];
  ccRecipients?: GraphRecipient[];
  receivedDateTime?: string;
  bodyPreview?: string;
  body?: { contentType?: string; content?: string };
  internetMessageId?: string;
}

interface GraphMessageListResponse {
  value?: GraphMessageResource[];
  '@odata.nextLink'?: string;
}

function formatAddress(recipient: GraphRecipient | undefined): string {
  const email = recipient?.emailAddress;
  if (!email) return '';
  const name = sanitizeHeaderValue(email.name, 120);
  const address = sanitizeHeaderValue(email.address, 254);
  if (!address) return name;
  if (name && name.toLowerCase() !== address.toLowerCase()) return `${name} <${address}>`;
  return address;
}

function formatRecipients(list: GraphRecipient[] | undefined): string {
  if (!Array.isArray(list)) return '';
  return list
    .slice(0, 20)
    .map((recipient) => formatAddress(recipient))
    .filter(Boolean)
    .join(', ');
}

function extractAddress(recipient: GraphRecipient | undefined): string {
  const email = recipient?.emailAddress;
  return sanitizeHeaderValue(email?.address, 254);
}

function parseGraphMessage(resource: GraphMessageResource): EmailMessage {
  const contentType = (resource.body?.contentType ?? '').toLowerCase();
  const rawContent = typeof resource.body?.content === 'string' ? resource.body.content : '';
  let extracted: { text: string; truncated: boolean };
  if (contentType === 'html') {
    extracted = htmlToPlainText(rawContent);
  } else if (contentType === 'text') {
    extracted = sanitizeBodyText(rawContent);
  } else {
    extracted = sanitizeBodyText(resource.bodyPreview ?? '', EMAIL_LIMITS.maxSnippetChars);
  }
  const dateRaw = typeof resource.receivedDateTime === 'string' ? Date.parse(resource.receivedDateTime) : NaN;
  return {
    id: sanitizeHeaderValue(resource.id, 300) || 'unknown',
    from: formatAddress(resource.from),
    to: formatRecipients(resource.toRecipients),
    cc: formatRecipients(resource.ccRecipients),
    subject: sanitizeHeaderValue(resource.subject, EMAIL_LIMITS.maxSubjectChars) || '(No subject)',
    date: Number.isFinite(dateRaw) ? new Date(dateRaw).toISOString() : '',
    text: extracted.text,
    truncated: extracted.truncated,
    messageIdHeader: sanitizeHeaderValue(resource.internetMessageId, 998) || undefined,
  };
}

const MESSAGE_SELECT =
  'id,conversationId,subject,from,toRecipients,ccRecipients,receivedDateTime,body,internetMessageId,bodyPreview';
const LIST_SELECT = 'id,conversationId,subject,from,toRecipients,receivedDateTime,bodyPreview';

function toStoredTokens(token: MsTokenResponse, email: string, previousRefresh?: string | null): StoredTokens {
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

export function createOutlookAdapter(
  config: OutlookClientConfig,
  deps: { fetch: FetchLike; timeoutMs?: number },
): EmailProviderAdapter {
  const fetchImpl = deps.fetch;
  const timeoutMs = deps.timeoutMs;
  const tenant = encodeURIComponent(config.tenantId || 'common');
  const loginBase = `https://login.microsoftonline.com/${tenant}/oauth2/v2.0`;

  const authorizedGet = (tokens: StoredTokens, url: string) =>
    requestJson(fetchImpl, url, { method: 'GET', headers: { Authorization: `Bearer ${tokens.accessToken}` } }, { timeoutMs });

  const authorizedRequest = (tokens: StoredTokens, url: string, method: string, body?: unknown) =>
    requestJson(
      fetchImpl,
      url,
      {
        method,
        headers: {
          Authorization: `Bearer ${tokens.accessToken}`,
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      },
      { timeoutMs },
    );

  const tokenRequest = async (params: Record<string, string>): Promise<MsTokenResponse> => {
    const result = await requestJson(
      fetchImpl,
      `${loginBase}/token`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: formEncode(params),
      },
      { timeoutMs },
    );
    return (result.body ?? {}) as MsTokenResponse;
  };

  const adapter: EmailProviderAdapter = {
    id: 'outlook',
    scopes: OUTLOOK_SCOPES,

    buildAuthUrl({ state, codeChallenge, redirectUri }) {
      const params = new URLSearchParams({
        client_id: config.clientId,
        response_type: 'code',
        redirect_uri: redirectUri,
        response_mode: 'query',
        scope: OUTLOOK_SCOPES.join(' '),
        state,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
        prompt: 'select_account',
      });
      return `${loginBase}/authorize?${params.toString()}`;
    },

    async exchangeCode({ code, codeVerifier, redirectUri }) {
      const token = await tokenRequest({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        code,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
        code_verifier: codeVerifier,
        scope: OUTLOOK_SCOPES.join(' '),
      });
      if (!token.access_token) {
        throw new ProviderRequestError(502, 'The email provider did not return an access token.', 'missing_token');
      }
      let email = '';
      try {
        const me = await requestJson(
          fetchImpl,
          `${GRAPH_BASE}/me?$select=mail,userPrincipalName`,
          { method: 'GET', headers: { Authorization: `Bearer ${token.access_token}` } },
          { timeoutMs },
        );
        const data = (me.body ?? {}) as { mail?: unknown; userPrincipalName?: unknown };
        const candidate = typeof data.mail === 'string' && data.mail ? data.mail : data.userPrincipalName;
        email = typeof candidate === 'string' ? sanitizeHeaderValue(candidate, 254) : '';
      } catch {
        email = '';
      }
      return toStoredTokens(token, email || 'Microsoft account');
    },

    async refreshTokens(tokens) {
      if (!tokens.refreshToken) throw new ProviderAuthError('No refresh token is available.');
      let token: MsTokenResponse;
      try {
        token = await tokenRequest({
          client_id: config.clientId,
          client_secret: config.clientSecret,
          refresh_token: tokens.refreshToken,
          grant_type: 'refresh_token',
          scope: OUTLOOK_SCOPES.join(' '),
        });
      } catch (error) {
        if (error instanceof ProviderRequestError && (error.status === 400 || error.status === 401)) {
          throw new ProviderAuthError('The stored Outlook authorization is no longer valid.');
        }
        throw error;
      }
      const next = toStoredTokens(token, tokens.email, tokens.refreshToken);
      return { ...next, connectedAt: tokens.connectedAt, scope: next.scope ?? tokens.scope };
    },

    async revoke(tokens) {
      // Microsoft has no per-token delegation revoke endpoint for public clients.
      // Disconnection removes the encrypted tokens from the browser cookie, so
      // BriefReady can no longer call Microsoft Graph on the user's behalf.
      void tokens;
    },

    async listConversations(tokens, options: ListConversationsOptions): Promise<ListConversationsResult> {
      const pageSize = Math.min(Math.max(1, options.pageSize), 25);
      const nextLink = assertGraphNextLink(options.pageToken);
      let url: string;
      if (nextLink) {
        url = nextLink;
      } else {
        const params = new URLSearchParams();
        params.set('$top', String(pageSize));
        params.set('$select', LIST_SELECT);
        const query = sanitizeHeaderValue(options.query, EMAIL_LIMITS.maxSearchChars);
        if (query) {
          // $search cannot be combined with $orderby; escape embedded double quotes.
          params.set('$search', `"${query.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`);
        } else {
          params.set('$orderby', 'receivedDateTime desc');
        }
        url = `${GRAPH_BASE}/me/mailFolders/inbox/messages?${params.toString()}`;
      }

      const result = await authorizedGet(tokens, url);
      const data = (result.body ?? {}) as GraphMessageListResponse;
      const messages = Array.isArray(data.value) ? data.value : [];

      const order: string[] = [];
      const byConversation = new Map<string, ConversationSummary>();
      for (const message of messages) {
        const conversationId = typeof message.conversationId === 'string' ? message.conversationId : '';
        if (!conversationId || !/^[A-Za-z0-9+/=_-]{1,400}$/.test(conversationId)) continue;
        const dateRaw = typeof message.receivedDateTime === 'string' ? Date.parse(message.receivedDateTime) : NaN;
        const date = Number.isFinite(dateRaw) ? new Date(dateRaw).toISOString() : '';
        const existing = byConversation.get(conversationId);
        if (existing) {
          existing.messageCount += 1;
          // Messages are newest-first; keep the newest date and snippet.
          if (date && (!existing.date || date > existing.date)) {
            existing.date = date;
            existing.snippet = truncateText(
              sanitizeHeaderValue(message.bodyPreview, EMAIL_LIMITS.maxSnippetChars),
              EMAIL_LIMITS.maxSnippetChars,
            ).text;
          }
          continue;
        }
        const summary: ConversationSummary = {
          id: conversationId,
          subject: sanitizeHeaderValue(message.subject, EMAIL_LIMITS.maxSubjectChars) || '(No subject)',
          from: formatAddress(message.from),
          to: formatRecipients(message.toRecipients),
          date,
          snippet: truncateText(
            sanitizeHeaderValue(message.bodyPreview, EMAIL_LIMITS.maxSnippetChars),
            EMAIL_LIMITS.maxSnippetChars,
          ).text,
          messageCount: 1,
        };
        byConversation.set(conversationId, summary);
        order.push(conversationId);
      }

      const nextPageToken = typeof data['@odata.nextLink'] === 'string'
        ? assertGraphNextLink(data['@odata.nextLink']) ?? null
        : null;
      return {
        conversations: order.map((id) => byConversation.get(id)!),
        nextPageToken,
      };
    },

    async getConversation(tokens, conversationId): Promise<ConversationDetail> {
      const id = assertGraphConversationId(conversationId);
      const filter = `conversationId eq '${id.replace(/'/g, "''")}'`;
      const params = new URLSearchParams();
      params.set('$filter', filter);
      params.set('$orderby', 'receivedDateTime asc');
      params.set('$top', String(EMAIL_LIMITS.maxMessagesPerConversation));
      params.set('$select', MESSAGE_SELECT);
      const result = await authorizedGet(tokens, `${GRAPH_BASE}/me/messages?${params.toString()}`);
      const data = (result.body ?? {}) as GraphMessageListResponse;
      const resources = Array.isArray(data.value) ? data.value : [];
      if (resources.length === 0) {
        throw new ProviderRequestError(404, 'Conversation not found.', 'not_found');
      }
      let truncated = resources.length >= EMAIL_LIMITS.maxMessagesPerConversation || Boolean(data['@odata.nextLink']);
      const messages = resources.slice(0, EMAIL_LIMITS.maxMessagesPerConversation).map(parseGraphMessage);
      if (messages.some((message) => message.truncated)) truncated = true;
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
        provider: 'outlook',
        accountEmail: tokens.email,
        subject: messages[0].subject,
        participants,
        messages,
        truncated,
      };
    },

    async sendReply(tokens, reply: ReplyInput): Promise<SendResult> {
      const messageId = reply.replyToMessageId;
      if (!messageId || messageId.length > 300 || /[^A-Za-z0-9+/=_-]/.test(messageId)) {
        throw new ProviderInputError('Invalid message id for reply.', 'invalid_id');
      }
      const body = sanitizeBodyText(reply.body, EMAIL_LIMITS.maxReplyBodyChars);
      if (!body.text) throw new ProviderInputError('The reply body is required.', 'empty_body');

      // createReply keeps the original conversation thread and quotes the previous message.
      const created = await authorizedRequest(
        tokens,
        `${GRAPH_BASE}/me/messages/${encodeURIComponent(messageId)}/createReply`,
        'POST',
        { comment: body.text },
      );
      const draft = (created.body ?? {}) as { id?: unknown };
      const draftId = typeof draft.id === 'string' ? draft.id : '';
      if (!draftId || /[^A-Za-z0-9+/=_-]/.test(draftId) || draftId.length > 300) {
        throw new ProviderRequestError(502, 'The email provider did not create the reply draft.', 'send_unconfirmed');
      }
      // Apply the user-approved subject. Graph keeps the RE: prefix logic from the original.
      let subject = sanitizeHeaderValue(reply.subject, EMAIL_LIMITS.maxSubjectChars);
      if (!subject) subject = `Re: ${sanitizeHeaderValue(reply.subject, EMAIL_LIMITS.maxSubjectChars)}`.trim();
      if (subject) {
        await authorizedRequest(tokens, `${GRAPH_BASE}/me/messages/${encodeURIComponent(draftId)}`, 'PATCH', { subject });
      }
      await authorizedRequest(tokens, `${GRAPH_BASE}/me/messages/${encodeURIComponent(draftId)}/send`, 'POST');
      return { id: draftId };
    },
  };

  return adapter;
}

export function isOutlookInputError(error: unknown): error is ProviderInputError {
  return error instanceof ProviderInputError;
}
