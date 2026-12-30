// Shared types for the BriefReady client email assistant.

export type EmailProviderId = 'gmail' | 'outlook';

export const EMAIL_PROVIDER_IDS: EmailProviderId[] = ['gmail', 'outlook'];

/** Encrypted cookie payload for one connected provider account. */
export interface StoredTokens {
  accessToken: string;
  refreshToken: string | null;
  /** Epoch ms when the access token expires. */
  expiresAt: number;
  email: string;
  scope?: string;
  connectedAt: number;
}

export interface ConversationSummary {
  id: string;
  subject: string;
  from: string;
  to: string;
  /** ISO date string when available. */
  date: string;
  snippet: string;
  messageCount: number;
}

export interface EmailMessage {
  id: string;
  from: string;
  to: string;
  cc: string;
  subject: string;
  /** ISO date string when available. */
  date: string;
  text: string;
  truncated: boolean;
  /** RFC 5322 Message-ID header, used for threading replies. */
  messageIdHeader?: string;
  /** Provider thread id (Gmail). */
  threadId?: string;
}

export interface ConversationDetail {
  id: string;
  provider: EmailProviderId;
  accountEmail: string;
  subject: string;
  participants: string[];
  messages: EmailMessage[];
  truncated: boolean;
}

export interface ListConversationsOptions {
  query: string;
  pageToken?: string;
  pageSize: number;
}

export interface ListConversationsResult {
  conversations: ConversationSummary[];
  nextPageToken: string | null;
}

export interface ReplyInput {
  conversationId: string;
  replyToMessageId: string;
  replyToMessageIdHeader?: string;
  threadId?: string;
  to: string;
  subject: string;
  body: string;
}

export interface SendResult {
  id: string;
}

export interface EmailProviderAdapter {
  id: EmailProviderId;
  scopes: string[];
  buildAuthUrl(params: { state: string; codeChallenge: string; redirectUri: string }): string;
  exchangeCode(params: { code: string; codeVerifier: string; redirectUri: string }): Promise<StoredTokens>;
  refreshTokens(tokens: StoredTokens): Promise<StoredTokens>;
  revoke(tokens: StoredTokens): Promise<void>;
  listConversations(tokens: StoredTokens, options: ListConversationsOptions): Promise<ListConversationsResult>;
  getConversation(tokens: StoredTokens, conversationId: string): Promise<ConversationDetail>;
  sendReply(tokens: StoredTokens, reply: ReplyInput): Promise<SendResult>;
}

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export class ProviderAuthError extends Error {
  constructor(message = 'Provider rejected the access token.') {
    super(message);
    this.name = 'ProviderAuthError';
  }
}

export class ProviderRequestError extends Error {
  status: number;
  code: string;
  constructor(status: number, message: string, code = 'provider_error') {
    super(message);
    this.name = 'ProviderRequestError';
    this.status = status;
    this.code = code;
  }
}

export class ProviderInputError extends Error {
  code: string;
  constructor(message: string, code = 'invalid_request') {
    super(message);
    this.name = 'ProviderInputError';
    this.code = code;
  }
}
