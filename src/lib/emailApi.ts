// Browser client for the BriefReady email assistant API.
// All provider tokens stay in HttpOnly cookies handled by the server.

import type {
  AnalysisResponse,
  ConversationsResponse,
  ConversationResponse,
  DraftReplyResponse,
  EmailAnalysis,
  EmailProviderId,
  EmailStatus,
  ReplyGoal,
  SendResponse,
} from '../types/email';
import type { ProjectBrief } from '../types/brief';

export class EmailApiError extends Error {
  status: number;
  code?: string;
  reconnect?: boolean;

  constructor(message: string, status: number, code?: string, reconnect?: boolean) {
    super(message);
    this.name = 'EmailApiError';
    this.status = status;
    this.code = code;
    this.reconnect = reconnect;
  }
}

async function request<T>(path: string, init?: RequestInit, timeoutMs = 45000): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(path, {
      ...init,
      headers: {
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers ?? {}),
      },
      signal: controller.signal,
    });
    const data = (await response.json().catch(() => ({}))) as {
      error?: unknown;
      code?: unknown;
      reconnect?: unknown;
    } & T;
    if (!response.ok) {
      const message =
        typeof data.error === 'string' && data.error.trim()
          ? data.error.trim().slice(0, 240)
          : 'Something went wrong. Please try again.';
      throw new EmailApiError(
        message,
        response.status,
        typeof data.code === 'string' ? data.code : undefined,
        data.reconnect === true,
      );
    }
    return data as T;
  } catch (error) {
    if (error instanceof EmailApiError) throw error;
    if (error instanceof Error && error.name === 'AbortError') {
      throw new EmailApiError('The request took too long. Please try again.', 0, 'timeout');
    }
    throw new EmailApiError('Network error. Please check your connection and try again.', 0, 'network');
  } finally {
    window.clearTimeout(timer);
  }
}

export function briefForEmail(brief: ProjectBrief | null) {
  if (!brief) return null;
  return {
    title: brief.title,
    summary: brief.summary,
    requirements: brief.requirements.map((r) => ({
      title: r.title,
      status: r.status,
      evidence: r.evidence,
      note: r.note,
    })),
    deliverables: brief.deliverables.map((d) => ({ label: d.label, status: d.status })),
    questions: brief.questions.map((q) => ({
      question: q.question,
      priority: q.priority,
      reason: q.reason,
      resolved: q.resolved,
    })),
  };
}

export const emailApi = {
  status: () => request<EmailStatus>('/api/email/status', undefined, 15000),

  connect(provider: EmailProviderId) {
    // Full-page redirect to the provider's OAuth consent screen.
    window.location.assign(`/api/email/${provider}/connect?returnTo=%2F`);
  },

  disconnect: (provider: EmailProviderId) =>
    request<{ ok: boolean }>(`/api/email/${provider}/disconnect`, { method: 'POST' }),

  conversations: (provider: EmailProviderId, query: string, pageToken?: string) => {
    const params = new URLSearchParams();
    if (query.trim()) params.set('q', query.trim());
    if (pageToken) params.set('pageToken', pageToken);
    const suffix = params.toString() ? `?${params.toString()}` : '';
    return request<ConversationsResponse>(`/api/email/${provider}/conversations${suffix}`, undefined, 40000);
  },

  conversation: (provider: EmailProviderId, id: string) =>
    request<ConversationResponse>(`/api/email/${provider}/conversations/${encodeURIComponent(id)}`, undefined, 40000),

  analyze: (params: { provider: EmailProviderId; conversationId: string; brief: ProjectBrief | null }) =>
    request<AnalysisResponse>(
      '/api/email/analyze',
      {
        method: 'POST',
        body: JSON.stringify({
          provider: params.provider,
          conversationId: params.conversationId,
          brief: briefForEmail(params.brief),
        }),
      },
      50000,
    ),

  draftReply: (params: {
    provider: EmailProviderId;
    conversationId: string;
    goal: ReplyGoal;
    brief: ProjectBrief | null;
    analysis: EmailAnalysis | null;
    instructions?: string;
  }) =>
    request<DraftReplyResponse>(
      '/api/email/draft-reply',
      {
        method: 'POST',
        body: JSON.stringify({
          provider: params.provider,
          conversationId: params.conversationId,
          goal: params.goal,
          brief: briefForEmail(params.brief),
          analysis: params.analysis,
          ...(params.instructions?.trim() ? { instructions: params.instructions.trim() } : {}),
        }),
      },
      50000,
    ),

  send: (params: {
    provider: EmailProviderId;
    conversationId: string;
    replyToMessageId: string;
    to: string;
    subject: string;
    body: string;
    idempotencyKey: string;
  }) =>
    request<SendResponse>(
      '/api/email/send',
      {
        method: 'POST',
        body: JSON.stringify({ ...params, confirmed: true }),
      },
      45000,
    ),
};
