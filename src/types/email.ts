export type EmailProviderId = 'gmail' | 'outlook';

export type ReplyGoal =
  | 'clarify'
  | 'confirm'
  | 'scope_change'
  | 'request_assets'
  | 'timeline'
  | 'budget'
  | 'next_steps';

export interface ProviderStatus {
  configured: boolean;
  connected: boolean;
  email: string | null;
}

export interface EmailStatus {
  configured: boolean;
  appUrlConfigured: boolean;
  aiConfigured: boolean;
  providers: Record<EmailProviderId, ProviderStatus>;
}

export interface ConversationSummary {
  id: string;
  subject: string;
  from: string;
  to: string;
  date: string;
  snippet: string;
  messageCount: number;
}

export interface ConversationsResponse {
  provider: EmailProviderId;
  conversations: ConversationSummary[];
  nextPageToken: string | null;
}

export interface EmailMessage {
  id: string;
  from: string;
  to: string;
  cc: string;
  subject: string;
  date: string;
  text: string;
  truncated: boolean;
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

export interface ConversationResponse {
  conversation: ConversationDetail;
}

export interface AnalyzedQuoteItem {
  title: string;
  quote: string;
  note: string;
}

export interface EmailAnalysis {
  summary: string;
  newRequirements: AnalyzedQuoteItem[];
  changedRequirements: { title: string; quote: string; change: string }[];
  satisfiedRequirements: AnalyzedQuoteItem[];
  missingInformation: { item: string; why: string }[];
  contradictions: { description: string; quotes: string[] }[];
  pendingDecisions: { decision: string; quote: string }[];
  scopeChanges: { description: string; quote: string; impact: string }[];
  potentialDeliverables: { label: string; quote: string; status: 'confirmed' | 'to_confirm' }[];
  clarifyingQuestions: { question: string; priority: 'high' | 'medium' | 'low'; reason: string }[];
}

export interface AnalysisResponse {
  provider: EmailProviderId;
  analysis: EmailAnalysis;
  reference: {
    conversationId: string;
    subject: string;
    accountEmail: string;
    participants: string[];
    messageCount: number;
    truncated: boolean;
  };
}

export interface DraftReplyResponse {
  provider: EmailProviderId;
  draft: { subject: string; body: string; to: string | null };
  reference: {
    conversationId: string;
    subject: string;
    accountEmail: string;
    replyToMessageId: string;
    replyToFrom: string;
    replyToDate: string;
    messageCount: number;
  };
}

export interface SendResponse {
  ok: true;
  provider: EmailProviderId;
  sent: {
    id: string;
    to: string;
    subject: string;
    conversationId: string;
    sentAt: string;
  };
}

export const PROVIDER_LABELS: Record<EmailProviderId, string> = {
  gmail: 'Gmail',
  outlook: 'Outlook',
};

export const REPLY_GOAL_LABELS: Record<ReplyGoal, string> = {
  clarify: 'Ask for clarification',
  confirm: 'Confirm requirements',
  scope_change: 'Respond to a scope change',
  request_assets: 'Request missing assets',
  timeline: 'Discuss timelines',
  budget: 'Discuss budgets',
  next_steps: 'Summarize next steps',
};
