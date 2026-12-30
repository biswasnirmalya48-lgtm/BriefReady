import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Inbox,
  Loader2,
  Mail,
  PenLine,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { EmailApiError, emailApi } from '../lib/emailApi';
import {
  PROVIDER_LABELS,
  REPLY_GOAL_LABELS,
  type EmailAnalysis,
  type EmailProviderId,
  type EmailStatus,
  type ConversationDetail,
  type ConversationSummary,
  type DraftReplyResponse,
  type ReplyGoal,
} from '../types/email';
import type { ProjectBrief } from '../types/brief';

interface EmailAssistantViewProps {
  brief: ProjectBrief | null;
  onToast: (message: string) => void;
}

interface OAuthNotice {
  tone: 'success' | 'error';
  text: string;
}

const PROVIDERS: EmailProviderId[] = ['gmail', 'outlook'];

const CONNECTION_ERRORS: Record<string, string> = {
  access_denied: 'You cancelled the authorization. No account was connected.',
  invalid_state: 'The sign-in request expired or could not be verified. Please try connecting again.',
  exchange_failed: 'The email provider did not complete the connection. Please try again.',
  provider_denied: 'The email provider refused the sign-in. Please try again.',
  provider_timeout: 'The email provider did not respond in time. Please try again.',
  no_refresh_token: 'The provider did not grant offline access. Try again and allow the requested permissions.',
  not_configured: 'This email provider is not set up on the server yet.',
};

function makeConfirmKey(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function formatDate(iso: string): string {
  if (!iso) return 'Unknown date';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'Unknown date';
  return new Date(ts).toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof EmailApiError) return error.message;
  return fallback;
}

function readOAuthNotice(): OAuthNotice | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const result = params.get('email');
  if (!result) return null;
  const provider = params.get('provider');
  const providerLabel = provider === 'outlook' ? 'Outlook' : provider === 'gmail' ? 'Gmail' : 'Email';
  const reason = params.get('reason') ?? '';
  // Clean the OAuth result from the URL so a refresh does not repeat the notice.
  params.delete('email');
  params.delete('provider');
  params.delete('reason');
  const query = params.toString();
  window.history.replaceState({}, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
  if (result === 'connected') {
    return { tone: 'success', text: `${providerLabel} connected. You can now choose a conversation to analyze.` };
  }
  return { tone: 'error', text: CONNECTION_ERRORS[reason] ?? 'The email connection failed. Please try again.' };
}

function NoticeBanner({ notice, onDismiss }: { notice: OAuthNotice; onDismiss?: () => void }) {
  const isError = notice.tone === 'error';
  return (
    <div
      role={isError ? 'alert' : 'status'}
      className={`flex items-start justify-between gap-3 rounded-xl border-2 px-4 py-3 text-sm font-semibold poster-card-shadow ${
        isError ? 'border-poster-red bg-cream-card text-poster-red-dark' : 'border-cobalt bg-cream-card text-cobalt'
      }`}
    >
      <span className="flex items-start gap-2">
        {isError ? (
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        ) : (
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        )}
        <span>{notice.text}</span>
      </span>
      {onDismiss && (
        <button type="button" onClick={onDismiss} className="text-xs font-bold underline underline-offset-2 cursor-pointer">
          Dismiss
        </button>
      )}
    </div>
  );
}

function Quote({ text }: { text: string }) {
  if (!text) return null;
  return (
    <blockquote className="mt-2 border-l-4 border-cobalt bg-cream px-3 py-2 text-sm italic text-espresso-muted">
      “{text}”
    </blockquote>
  );
}

function AnalysisPanel({ analysis }: { analysis: EmailAnalysis }) {
  const hasAny =
    analysis.newRequirements.length +
      analysis.changedRequirements.length +
      analysis.satisfiedRequirements.length +
      analysis.missingInformation.length +
      analysis.contradictions.length +
      analysis.pendingDecisions.length +
      analysis.scopeChanges.length +
      analysis.potentialDeliverables.length +
      analysis.clarifyingQuestions.length >
    0;

  return (
    <div className="mt-5 space-y-5">
      <div className="rounded-lg border-2 border-espresso bg-cream px-4 py-3">
        <p className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-cobalt">Summary</p>
        <p className="mt-1 text-sm leading-relaxed text-espresso">{analysis.summary || 'No summary returned.'}</p>
      </div>

      {!hasAny && (
        <p className="text-sm text-espresso-muted">
          The analysis found no new, changed, or missing items in this conversation.
        </p>
      )}

      {analysis.newRequirements.length > 0 && (
        <section aria-label="New requirements">
          <h4 className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-poster-red">New requirements</h4>
          <ul className="mt-2 space-y-2">
            {analysis.newRequirements.map((item, i) => (
              <li key={`new-${i}`} className="rounded-lg border border-espresso/20 bg-cream-card px-3 py-2 text-sm">
                <p className="font-bold text-espresso">{item.title}</p>
                {item.note && <p className="mt-0.5 text-espresso-muted">{item.note}</p>}
                <Quote text={item.quote} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {analysis.changedRequirements.length > 0 && (
        <section aria-label="Changed requirements">
          <h4 className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-cobalt">Changed requirements</h4>
          <ul className="mt-2 space-y-2">
            {analysis.changedRequirements.map((item, i) => (
              <li key={`changed-${i}`} className="rounded-lg border border-espresso/20 bg-cream-card px-3 py-2 text-sm">
                <p className="font-bold text-espresso">{item.title}</p>
                <p className="mt-0.5 text-espresso-muted">{item.change}</p>
                <Quote text={item.quote} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {analysis.satisfiedRequirements.length > 0 && (
        <section aria-label="Requirements already satisfied">
          <h4 className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-cobalt">
            Already satisfied by the brief
          </h4>
          <ul className="mt-2 space-y-2">
            {analysis.satisfiedRequirements.map((item, i) => (
              <li key={`sat-${i}`} className="rounded-lg border border-espresso/20 bg-cream-card px-3 py-2 text-sm">
                <p className="font-bold text-espresso">{item.title}</p>
                {item.note && <p className="mt-0.5 text-espresso-muted">{item.note}</p>}
                <Quote text={item.quote} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {analysis.missingInformation.length > 0 && (
        <section aria-label="Missing information">
          <h4 className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-poster-red">Missing information</h4>
          <ul className="mt-2 space-y-2">
            {analysis.missingInformation.map((item, i) => (
              <li key={`miss-${i}`} className="rounded-lg border border-espresso/20 bg-cream-card px-3 py-2 text-sm">
                <p className="font-bold text-espresso">{item.item}</p>
                <p className="mt-0.5 text-espresso-muted">{item.why}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {analysis.contradictions.length > 0 && (
        <section aria-label="Contradictions">
          <h4 className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-poster-red">Contradictions</h4>
          <ul className="mt-2 space-y-2">
            {analysis.contradictions.map((item, i) => (
              <li key={`con-${i}`} className="rounded-lg border border-poster-red/40 bg-cream-card px-3 py-2 text-sm">
                <p className="font-bold text-espresso">{item.description}</p>
                {item.quotes.map((quote, qi) => (
                  <Quote key={`con-${i}-q-${qi}`} text={quote} />
                ))}
              </li>
            ))}
          </ul>
        </section>
      )}

      {analysis.pendingDecisions.length > 0 && (
        <section aria-label="Pending client decisions">
          <h4 className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-cobalt">Pending client decisions</h4>
          <ul className="mt-2 space-y-2">
            {analysis.pendingDecisions.map((item, i) => (
              <li key={`dec-${i}`} className="rounded-lg border border-espresso/20 bg-cream-card px-3 py-2 text-sm">
                <p className="font-bold text-espresso">{item.decision}</p>
                <Quote text={item.quote} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {analysis.scopeChanges.length > 0 && (
        <section aria-label="Scope changes">
          <h4 className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-poster-red">Scope changes</h4>
          <ul className="mt-2 space-y-2">
            {analysis.scopeChanges.map((item, i) => (
              <li key={`scope-${i}`} className="rounded-lg border border-espresso/20 bg-cream-card px-3 py-2 text-sm">
                <p className="font-bold text-espresso">{item.description}</p>
                <p className="mt-0.5 text-espresso-muted">{item.impact}</p>
                <Quote text={item.quote} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {analysis.potentialDeliverables.length > 0 && (
        <section aria-label="Potential deliverables">
          <h4 className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-cobalt">Potential deliverables</h4>
          <ul className="mt-2 flex flex-wrap gap-2">
            {analysis.potentialDeliverables.map((item, i) => (
              <li
                key={`deliv-${i}`}
                className="rounded-full border-2 border-espresso bg-cream-card px-3 py-1 text-xs font-bold text-espresso"
                title={item.quote || undefined}
              >
                {item.label}
                <span className={`ml-2 text-[10px] uppercase ${item.status === 'confirmed' ? 'text-poster-red' : 'text-cobalt'}`}>
                  {item.status === 'confirmed' ? 'Confirmed' : 'To confirm'}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {analysis.clarifyingQuestions.length > 0 && (
        <section aria-label="Clarifying questions">
          <h4 className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-cobalt">Questions for the client</h4>
          <ul className="mt-2 space-y-2">
            {analysis.clarifyingQuestions.map((item, i) => (
              <li key={`q-${i}`} className="rounded-lg border border-espresso/20 bg-cream-card px-3 py-2 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold text-espresso">{item.question}</p>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                      item.priority === 'high'
                        ? 'bg-poster-red text-cream'
                        : item.priority === 'medium'
                          ? 'bg-cobalt text-cream'
                          : 'bg-cream-deep text-espresso'
                    }`}
                  >
                    {item.priority}
                  </span>
                </div>
                {item.reason && <p className="mt-0.5 text-espresso-muted">{item.reason}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export function EmailAssistantView({ brief, onToast }: EmailAssistantViewProps) {
  const [status, setStatus] = useState<EmailStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [activeProvider, setActiveProvider] = useState<EmailProviderId>('gmail');
  const [notice, setNotice] = useState<OAuthNotice | null>(() => readOAuthNotice());
  const [disconnecting, setDisconnecting] = useState<EmailProviderId | null>(null);

  const [searchText, setSearchText] = useState('');
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [conversations, setConversations] = useState<ConversationSummary[] | null>(null);
  const [pageTokens, setPageTokens] = useState<(string | undefined)[]>([undefined]);
  const [pageIndex, setPageIndex] = useState(0);
  const [nextPageToken, setNextPageToken] = useState<string | null>(null);
  const [lastQuery, setLastQuery] = useState('');
  const listRequestRef = useRef(0);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const detailRequestRef = useRef(0);

  const [analysis, setAnalysis] = useState<EmailAnalysis | null>(null);
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const [goal, setGoal] = useState<ReplyGoal>('clarify');
  const [draftNotes, setDraftNotes] = useState('');
  const [draft, setDraft] = useState<{ to: string; subject: string; body: string } | null>(null);
  const [draftReference, setDraftReference] = useState<DraftReplyResponse['reference'] | null>(null);
  const [draftLoading, setDraftLoading] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const draftRequestRef = useRef(0);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmKey, setConfirmKey] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sendSuccess, setSendSuccess] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    setStatusLoading(true);
    setStatusError(null);
    try {
      const next = await emailApi.status();
      setStatus(next);
      const fromQuery = new URLSearchParams(window.location.search).get('provider');
      const preferred: EmailProviderId | null =
        fromQuery === 'gmail' || fromQuery === 'outlook' ? fromQuery : null;
      if (preferred && next.providers[preferred].connected) {
        setActiveProvider(preferred);
      } else if (next.providers.gmail.connected) {
        setActiveProvider('gmail');
      } else if (next.providers.outlook.connected) {
        setActiveProvider('outlook');
      }
    } catch (error) {
      setStatusError(errorMessage(error, 'Could not load the email connection status.'));
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const resetBrowseState = () => {
    setConversations(null);
    setListError(null);
    setPageTokens([undefined]);
    setPageIndex(0);
    setNextPageToken(null);
    setLastQuery('');
    setSelectedId(null);
    setDetail(null);
    setDetailError(null);
    setAnalysis(null);
    setAnalysisError(null);
    setDraft(null);
    setDraftReference(null);
    setDraftError(null);
    setConfirmOpen(false);
    setSendError(null);
    setSendSuccess(null);
    setConfirmKey('');
  };

  const handleProviderSelect = (provider: EmailProviderId) => {
    if (provider === activeProvider) return;
    setActiveProvider(provider);
    resetBrowseState();
  };

  const handleConnect = (provider: EmailProviderId) => {
    emailApi.connect(provider);
  };

  const handleDisconnect = async (provider: EmailProviderId) => {
    setDisconnecting(provider);
    setNotice(null);
    try {
      await emailApi.disconnect(provider);
      if (provider === activeProvider) resetBrowseState();
      setNotice({ tone: 'success', text: `${PROVIDER_LABELS[provider]} disconnected.` });
      onToast(`${PROVIDER_LABELS[provider]} disconnected.`);
      await loadStatus();
    } catch (error) {
      setNotice({ tone: 'error', text: errorMessage(error, 'Could not disconnect this account.') });
    } finally {
      setDisconnecting(null);
    }
  };

  const loadConversations = async (query: string, tokens: (string | undefined)[], index: number) => {
    const requestId = ++listRequestRef.current;
    setListLoading(true);
    setListError(null);
    setSelectedId(null);
    setDetail(null);
    setDetailError(null);
    setAnalysis(null);
    setAnalysisError(null);
    setDraft(null);
    setDraftReference(null);
    setDraftError(null);
    setConfirmOpen(false);
    setSendError(null);
    setSendSuccess(null);
    try {
      const result = await emailApi.conversations(activeProvider, query, tokens[index]);
      if (requestId !== listRequestRef.current) return;
      setConversations(result.conversations);
      setNextPageToken(result.nextPageToken);
      setPageTokens(tokens);
      setPageIndex(index);
      setLastQuery(query);
    } catch (error) {
      if (requestId !== listRequestRef.current) return;
      setConversations(null);
      setListError(errorMessage(error, 'Could not load conversations. Please try again.'));
    } finally {
      if (requestId === listRequestRef.current) setListLoading(false);
    }
  };

  const handleSearchSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    void loadConversations(searchText.trim(), [undefined], 0);
  };

  const handleLoadRecent = () => {
    setSearchText('');
    void loadConversations('', [undefined], 0);
  };

  const handleNextPage = () => {
    if (!nextPageToken) return;
    const tokens = [...pageTokens.slice(0, pageIndex + 1), nextPageToken];
    void loadConversations(lastQuery, tokens, pageIndex + 1);
  };

  const handlePrevPage = () => {
    if (pageIndex <= 0) return;
    void loadConversations(lastQuery, pageTokens, pageIndex - 1);
  };

  const handleSelectConversation = async (summary: ConversationSummary) => {
    setSelectedId(summary.id);
    const requestId = ++detailRequestRef.current;
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    setAnalysis(null);
    setAnalysisError(null);
    setDraft(null);
    setDraftReference(null);
    setDraftError(null);
    setConfirmOpen(false);
    setSendError(null);
    setSendSuccess(null);
    draftRequestRef.current += 1;
    try {
      const result = await emailApi.conversation(activeProvider, summary.id);
      if (requestId !== detailRequestRef.current) return;
      setDetail(result.conversation);
    } catch (error) {
      if (requestId !== detailRequestRef.current) return;
      setDetailError(errorMessage(error, 'Could not open this conversation. Please try again.'));
    } finally {
      if (requestId === detailRequestRef.current) setDetailLoading(false);
    }
  };

  const handleAnalyze = async () => {
    if (!selectedId) return;
    setAnalysisLoading(true);
    setAnalysisError(null);
    setConfirmOpen(false);
    try {
      const result = await emailApi.analyze({
        provider: activeProvider,
        conversationId: selectedId,
        brief,
      });
      setAnalysis(result.analysis);
    } catch (error) {
      setAnalysisError(errorMessage(error, 'Could not analyze this conversation. Please try again.'));
    } finally {
      setAnalysisLoading(false);
    }
  };

  const handleDraftReply = async () => {
    if (!selectedId) return;
    const requestId = ++draftRequestRef.current;
    setDraftLoading(true);
    setDraftError(null);
    setSendError(null);
    setSendSuccess(null);
    setConfirmOpen(false);
    try {
      const result = await emailApi.draftReply({
        provider: activeProvider,
        conversationId: selectedId,
        goal,
        brief,
        analysis,
        instructions: draftNotes,
      });
      if (requestId !== draftRequestRef.current) return;
      setDraft({ to: result.draft.to ?? '', subject: result.draft.subject, body: result.draft.body });
      setDraftReference(result.reference);
      setConfirmKey(makeConfirmKey());
    } catch (error) {
      if (requestId !== draftRequestRef.current) return;
      setDraftError(errorMessage(error, 'Could not draft a reply. Please try again.'));
    } finally {
      if (requestId === draftRequestRef.current) setDraftLoading(false);
    }
  };

  const updateDraft = (patch: Partial<{ to: string; subject: string; body: string }>) => {
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
    // Any edit creates a new confirmation version.
    setConfirmKey(makeConfirmKey());
    setConfirmOpen(false);
    setSendError(null);
    setSendSuccess(null);
  };

  const draftIsSendable = Boolean(
    draft && draft.to.trim() && draft.subject.trim() && draft.body.trim() && draftReference?.replyToMessageId,
  );

  const handleOpenConfirm = () => {
    if (!draftIsSendable) return;
    if (!confirmKey) setConfirmKey(makeConfirmKey());
    setSendError(null);
    setSendSuccess(null);
    setConfirmOpen(true);
  };

  const handleConfirmSend = async () => {
    if (!draft || !draftReference || !selectedId || sending) return;
    setSending(true);
    setSendError(null);
    try {
      const result = await emailApi.send({
        provider: activeProvider,
        conversationId: selectedId,
        replyToMessageId: draftReference.replyToMessageId,
        to: draft.to.trim(),
        subject: draft.subject.trim(),
        body: draft.body,
        idempotencyKey: confirmKey,
      });
      setConfirmOpen(false);
      setSendSuccess(`Reply sent to ${result.sent.to}.`);
      onToast('Reply sent.');
      // A new key is required before any further send.
      setConfirmKey(makeConfirmKey());
    } catch (error) {
      setSendError(errorMessage(error, 'Could not send the reply. Please check your connection and try again.'));
    } finally {
      setSending(false);
    }
  };

  const activeProviderStatus = status?.providers[activeProvider] ?? null;
  const anyConnected = Boolean(status && PROVIDERS.some((p) => status.providers[p].connected));
  const connectedProviders = useMemo(
    () => (status ? PROVIDERS.filter((p) => status.providers[p].configured) : []),
    [status],
  );

  const briefLabel = brief ? `Using active brief: “${brief.title}”` : 'No active brief in the workspace. The analysis will use only the email thread.';

  return (
    <main className="mx-auto max-w-[1120px] px-4 py-10 sm:px-8">
      <div className="mb-6">
        <span className="font-mono text-xs font-semibold tracking-[0.18em] text-cobalt">EMAIL ASSISTANT</span>
        <h1 className="mt-1 font-serif italic text-[clamp(2rem,4vw,3rem)] font-bold leading-tight text-espresso">
          Read the client thread. Reply with care.
        </h1>
        <p className="mt-2 max-w-[72ch] text-sm leading-relaxed text-espresso-muted sm:text-base">
          Connect Gmail or Outlook, pick one conversation, and compare it with your brief. Nothing is read until you
          ask, and no reply leaves your mailbox until you confirm it.
        </p>
      </div>

      <div className="space-y-4">
        {notice && <NoticeBanner notice={notice} onDismiss={() => setNotice(null)} />}

        {/* Step 1 — Connect accounts */}
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          aria-label="Email accounts"
          className="rounded-xl border-2 border-espresso bg-cream-card p-5 poster-card-shadow sm:p-6"
        >
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <span className="font-mono text-[11px] font-bold tracking-[0.16em] text-poster-red">01 · CONNECT</span>
              <h2 className="mt-0.5 font-serif text-xl font-bold text-espresso sm:text-2xl">Email accounts</h2>
            </div>
            <p className="text-xs text-espresso-muted">Tokens are encrypted and stored only in a secure cookie.</p>
          </div>

          {statusLoading && (
            <p className="mt-4 flex items-center gap-2 text-sm text-espresso-muted">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Checking connection status…
            </p>
          )}

          {statusError && (
            <div role="alert" className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border-2 border-poster-red bg-cream px-4 py-3 text-sm font-semibold text-poster-red-dark">
              <span>{statusError}</span>
              <button type="button" onClick={() => void loadStatus()} className="rounded-full border-2 border-espresso bg-cream-card px-4 py-1.5 text-xs font-bold cursor-pointer hover:bg-cream-deep">
                Retry
              </button>
            </div>
          )}

          {status && (
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              {PROVIDERS.map((provider) => {
                const info = status.providers[provider];
                const label = PROVIDER_LABELS[provider];
                return (
                  <div key={provider} className="flex flex-col justify-between gap-3 rounded-lg border-2 border-espresso bg-cream px-4 py-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className={`inline-block h-2.5 w-2.5 rounded-full border border-espresso ${info.connected ? 'bg-cobalt' : 'bg-cream-deep'}`} aria-hidden="true" />
                        <h3 className="font-poster text-lg tracking-wide text-espresso">{label.toUpperCase()}</h3>
                      </div>
                      <span className="rounded-full border border-espresso bg-cream-card px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-espresso-muted">
                        {info.connected ? 'Connected' : info.configured ? 'Not connected' : 'Not set up'}
                      </span>
                    </div>

                    {info.connected ? (
                      <>
                        <p className="break-all text-sm font-semibold text-espresso">{info.email ?? `${label} account`}</p>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={disconnecting === provider}
                            onClick={() => void handleDisconnect(provider)}
                            className="inline-flex items-center gap-1.5 rounded-full border-2 border-espresso bg-cream-card px-4 py-1.5 text-xs font-bold text-poster-red-dark cursor-pointer transition-colors hover:bg-poster-red hover:text-cream disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            {disconnecting === provider && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                            Disconnect
                          </button>
                          {activeProvider !== provider && (
                            <button
                              type="button"
                              onClick={() => handleProviderSelect(provider)}
                              className="rounded-full px-2 py-1.5 text-xs font-bold text-cobalt underline underline-offset-2 cursor-pointer"
                            >
                              Use {label}
                            </button>
                          )}
                        </div>
                      </>
                    ) : info.configured ? (
                      <>
                        <p className="text-sm text-espresso-muted">
                          Read selected conversations, draft replies, and send only after you confirm.
                        </p>
                        <div>
                          <button
                            type="button"
                            onClick={() => handleConnect(provider)}
                            className="inline-flex items-center gap-2 rounded-full border-2 border-espresso bg-cobalt px-5 py-2 text-sm font-bold text-cream poster-shadow-cobalt cursor-pointer transition-colors hover:bg-cobalt-dark"
                          >
                            <Mail className="h-4 w-4" aria-hidden="true" />
                            Connect {label}
                          </button>
                        </div>
                      </>
                    ) : (
                      <p className="text-xs leading-relaxed text-espresso-muted">
                        {label} is not set up on this server yet. An administrator must add the {label} OAuth client
                        ID and secret environment variables.
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </motion.section>

        {/* Step 2 — Conversations */}
        {status && anyConnected && (
          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, delay: 0.04 }}
            aria-label="Client conversations"
            className="rounded-xl border-2 border-espresso bg-cream-card p-5 poster-card-shadow sm:p-6"
          >
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <span className="font-mono text-[11px] font-bold tracking-[0.16em] text-poster-red">02 · READ</span>
                <h2 className="mt-0.5 font-serif text-xl font-bold text-espresso sm:text-2xl">Choose a conversation</h2>
              </div>
              <div role="tablist" aria-label="Connected mailbox" className="flex gap-1 rounded-full border-2 border-espresso bg-cream p-1">
                {connectedProviders.map((provider) => {
                  const isActive = provider === activeProvider;
                  const connected = status.providers[provider].connected;
                  return (
                    <button
                      key={provider}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      disabled={!connected}
                      onClick={() => handleProviderSelect(provider)}
                      className={`rounded-full px-4 py-1.5 text-xs font-bold transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer ${
                        isActive ? 'bg-cobalt text-cream' : 'text-espresso hover:text-cobalt'
                      }`}
                    >
                      {PROVIDER_LABELS[provider]}
                    </button>
                  );
                })}
              </div>
            </div>

            {!activeProviderStatus?.connected ? (
              <p className="mt-4 text-sm text-espresso-muted">Connect {PROVIDER_LABELS[activeProvider]} to choose a conversation.</p>
            ) : (
              <>
                <form onSubmit={handleSearchSubmit} className="mt-4 flex flex-col gap-2 sm:flex-row">
                  <label htmlFor="email-search" className="sr-only">
                    Search conversations
                  </label>
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-espresso-faint" aria-hidden="true" />
                    <input
                      id="email-search"
                      type="search"
                      maxLength={200}
                      value={searchText}
                      onChange={(event) => setSearchText(event.target.value)}
                      placeholder="Search by client, subject, or keyword…"
                      className="w-full rounded-full border-2 border-espresso bg-cream py-2 pl-9 pr-4 text-sm text-espresso placeholder:text-espresso-faint/80"
                    />
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      disabled={listLoading}
                      className="inline-flex items-center gap-2 rounded-full border-2 border-espresso bg-cobalt px-5 py-2 text-sm font-bold text-cream poster-shadow-cobalt cursor-pointer transition-colors hover:bg-cobalt-dark disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {listLoading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Search className="h-4 w-4" aria-hidden="true" />}
                      Search
                    </button>
                    <button
                      type="button"
                      onClick={handleLoadRecent}
                      disabled={listLoading}
                      className="rounded-full border-2 border-espresso bg-cream px-4 py-2 text-sm font-bold text-espresso cursor-pointer transition-colors hover:bg-cream-deep disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      Load recent
                    </button>
                  </div>
                </form>
                <p className="mt-2 text-xs text-espresso-muted">
                  BriefReady reads mail only for the search you run. There is no background inbox sync.
                </p>

                {listError && (
                  <div role="alert" className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border-2 border-poster-red bg-cream px-4 py-3 text-sm font-semibold text-poster-red-dark">
                    <span>{listError}</span>
                    <button
                      type="button"
                      onClick={() => void loadConversations(lastQuery, pageTokens, pageIndex)}
                      className="rounded-full border-2 border-espresso bg-cream-card px-4 py-1.5 text-xs font-bold cursor-pointer hover:bg-cream-deep"
                    >
                      Retry
                    </button>
                  </div>
                )}

                {conversations === null && !listLoading && !listError && (
                  <div className="mt-5 rounded-lg border-2 border-dashed border-espresso/40 bg-cream px-4 py-8 text-center">
                    <Inbox className="mx-auto h-8 w-8 text-espresso-faint" aria-hidden="true" />
                    <p className="mt-2 text-sm font-semibold text-espresso">No conversations loaded yet</p>
                    <p className="mt-1 text-xs text-espresso-muted">Search or load recent conversations to begin.</p>
                  </div>
                )}

                {listLoading && (
                  <p className="mt-5 flex items-center gap-2 text-sm text-espresso-muted">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading conversations…
                  </p>
                )}

                {conversations !== null && !listLoading && (
                  <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-12">
                    {/* Conversation list */}
                    <div className="lg:col-span-5">
                      {conversations.length === 0 ? (
                        <div className="rounded-lg border-2 border-dashed border-espresso/40 bg-cream px-4 py-8 text-center">
                          <Inbox className="mx-auto h-8 w-8 text-espresso-faint" aria-hidden="true" />
                          <p className="mt-2 text-sm font-semibold text-espresso">No conversations found</p>
                          <p className="mt-1 text-xs text-espresso-muted">
                            {lastQuery ? 'Try a different search, or load recent conversations.' : 'This mailbox has no recent conversations.'}
                          </p>
                        </div>
                      ) : (
                        <ul className="space-y-2" aria-label="Conversations">
                          {conversations.map((item) => {
                            const isSelected = selectedId === item.id;
                            return (
                              <li key={item.id}>
                                <button
                                  type="button"
                                  onClick={() => void handleSelectConversation(item)}
                                  aria-pressed={isSelected}
                                  className={`w-full rounded-lg border-2 px-3 py-3 text-left transition-colors cursor-pointer ${
                                    isSelected
                                      ? 'border-cobalt bg-cream shadow-[0_4px_0_rgba(23,62,165,0.25)]'
                                      : 'border-espresso/20 bg-cream-card hover:border-espresso hover:bg-cream'
                                  }`}
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <p className="line-clamp-2 text-sm font-bold text-espresso">{item.subject}</p>
                                    <span className="shrink-0 rounded-full border border-espresso/30 bg-cream px-2 py-0.5 font-mono text-[10px] font-bold text-espresso-muted">
                                      {item.messageCount} msg
                                    </span>
                                  </div>
                                  <p className="mt-1 truncate text-xs font-semibold text-cobalt">{item.from || 'Unknown sender'}</p>
                                  <p className="text-[11px] text-espresso-faint">{formatDate(item.date)}</p>
                                  {item.snippet && <p className="mt-1 line-clamp-2 text-xs text-espresso-muted">{item.snippet}</p>}
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      )}

                      {(pageIndex > 0 || nextPageToken) && (
                        <div className="mt-3 flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={handlePrevPage}
                            disabled={pageIndex <= 0 || listLoading}
                            className="inline-flex items-center gap-1 rounded-full border-2 border-espresso bg-cream-card px-3 py-1.5 text-xs font-bold text-espresso cursor-pointer hover:bg-cream-deep disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" /> Previous
                          </button>
                          <span className="font-mono text-[11px] font-bold text-espresso-muted">Page {pageIndex + 1}</span>
                          <button
                            type="button"
                            onClick={handleNextPage}
                            disabled={!nextPageToken || listLoading}
                            className="inline-flex items-center gap-1 rounded-full border-2 border-espresso bg-cream-card px-3 py-1.5 text-xs font-bold text-espresso cursor-pointer hover:bg-cream-deep disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            Next <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Conversation detail */}
                    <div className="lg:col-span-7">
                      {!selectedId && (
                        <div className="rounded-lg border-2 border-dashed border-espresso/40 bg-cream px-4 py-10 text-center">
                          <Mail className="mx-auto h-8 w-8 text-espresso-faint" aria-hidden="true" />
                          <p className="mt-2 text-sm font-semibold text-espresso">Select one conversation</p>
                          <p className="mt-1 text-xs text-espresso-muted">
                            Only the conversation you pick is read and analyzed.
                          </p>
                        </div>
                      )}

                      {selectedId && detailLoading && (
                        <p className="flex items-center gap-2 text-sm text-espresso-muted">
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Opening conversation…
                        </p>
                      )}

                      {detailError && (
                        <div role="alert" className="rounded-lg border-2 border-poster-red bg-cream px-4 py-3 text-sm font-semibold text-poster-red-dark">
                          {detailError}
                        </div>
                      )}

                      {detail && (
                        <div className="rounded-lg border-2 border-espresso bg-cream p-4">
                          <div className="flex flex-wrap items-start justify-between gap-2 border-b-2 border-dashed border-espresso/25 pb-3">
                            <div>
                              <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-cobalt">Conversation</p>
                              <h3 className="mt-0.5 text-base font-bold text-espresso sm:text-lg">{detail.subject}</h3>
                              <p className="mt-0.5 break-all text-xs text-espresso-muted">
                                {detail.messages.length} message{detail.messages.length === 1 ? '' : 's'} · {PROVIDER_LABELS[detail.provider]} · {detail.accountEmail}
                              </p>
                            </div>
                          </div>

                          <ol className="mt-3 space-y-3">
                            {detail.messages.map((message, index) => (
                              <li key={`${message.id}-${index}`} className="rounded-lg border border-espresso/20 bg-cream-card px-3 py-3">
                                <p className="text-xs font-bold text-espresso">{message.from || 'Unknown sender'}</p>
                                <p className="text-[11px] text-espresso-muted">
                                  To: {message.to || 'Unknown'} · {formatDate(message.date)}
                                </p>
                                {message.cc && <p className="text-[11px] text-espresso-muted">Cc: {message.cc}</p>}
                                <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-espresso">
                                  {message.text || '(This message has no readable text content.)'}
                                </p>
                                {message.truncated && (
                                  <p className="mt-1 text-[11px] font-semibold text-poster-red-dark">Message shortened because it is very long.</p>
                                )}
                              </li>
                            ))}
                          </ol>
                          {detail.truncated && (
                            <p className="mt-2 text-[11px] font-semibold text-poster-red-dark">
                              Only the most recent messages of this very long conversation are shown.
                            </p>
                          )}

                          {/* AI analysis controls */}
                          <div className="mt-4 border-t-2 border-dashed border-espresso/25 pt-4">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <div>
                                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-poster-red">03 · ANALYZE</p>
                                <p className="mt-0.5 text-xs text-espresso-muted">{briefLabel}</p>
                              </div>
                              <button
                                type="button"
                                onClick={() => void handleAnalyze()}
                                disabled={analysisLoading}
                                className="inline-flex items-center gap-2 rounded-full border-2 border-espresso bg-cobalt px-5 py-2 text-sm font-bold text-cream poster-shadow-cobalt cursor-pointer transition-colors hover:bg-cobalt-dark disabled:opacity-50 disabled:cursor-not-allowed"
                              >
                                {analysisLoading ? (
                                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                                ) : (
                                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                                )}
                                {analysisLoading ? 'Analyzing…' : 'Analyze against brief'}
                              </button>
                            </div>

                            {analysisError && (
                              <div role="alert" className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border-2 border-poster-red bg-cream-card px-4 py-3 text-sm font-semibold text-poster-red-dark">
                                <span>{analysisError}</span>
                                <button type="button" onClick={() => void handleAnalyze()} className="rounded-full border-2 border-espresso bg-cream px-4 py-1.5 text-xs font-bold cursor-pointer hover:bg-cream-deep">
                                  Retry
                                </button>
                              </div>
                            )}

                            {analysis && (
                              <p className="mt-3 flex items-center gap-1.5 text-[11px] font-semibold text-espresso-muted">
                                <ShieldCheck className="h-3.5 w-3.5 text-cobalt" aria-hidden="true" />
                                Quotes are checked against the real message text. Unverified quotes are removed.
                              </p>
                            )}
                            {analysis && <AnalysisPanel analysis={analysis} />}
                          </div>

                          {/* Reply drafting */}
                          <div className="mt-5 border-t-2 border-dashed border-espresso/25 pt-4">
                            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-poster-red">04 · DRAFT REPLY</p>
                            <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                              <div>
                                <label htmlFor="reply-goal" className="text-xs font-bold text-espresso">
                                  Goal
                                </label>
                                <select
                                  id="reply-goal"
                                  value={goal}
                                  onChange={(event) => setGoal(event.target.value as ReplyGoal)}
                                  className="mt-1 w-full rounded-lg border-2 border-espresso bg-cream-card px-3 py-2 text-sm text-espresso"
                                >
                                  {(Object.keys(REPLY_GOAL_LABELS) as ReplyGoal[]).map((key) => (
                                    <option key={key} value={key}>
                                      {REPLY_GOAL_LABELS[key]}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div>
                                <label htmlFor="reply-notes" className="text-xs font-bold text-espresso">
                                  Notes for the draft <span className="font-normal text-espresso-faint">(optional)</span>
                                </label>
                                <input
                                  id="reply-notes"
                                  type="text"
                                  maxLength={1000}
                                  value={draftNotes}
                                  onChange={(event) => setDraftNotes(event.target.value)}
                                  placeholder="e.g., mention we need the logo files first"
                                  className="mt-1 w-full rounded-lg border-2 border-espresso bg-cream-card px-3 py-2 text-sm text-espresso placeholder:text-espresso-faint/80"
                                />
                              </div>
                            </div>
                            <div className="mt-3">
                              <button
                                type="button"
                                onClick={() => void handleDraftReply()}
                                disabled={draftLoading}
                                className="inline-flex items-center gap-2 rounded-full border-2 border-espresso bg-cobalt px-5 py-2 text-sm font-bold text-cream poster-shadow-cobalt cursor-pointer transition-colors hover:bg-cobalt-dark disabled:opacity-50 disabled:cursor-not-allowed"
                              >
                                {draftLoading ? (
                                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                                ) : (
                                  <PenLine className="h-4 w-4" aria-hidden="true" />
                                )}
                                {draftLoading ? 'Drafting…' : 'Draft reply'}
                              </button>
                              <p className="mt-1.5 text-[11px] text-espresso-muted">
                                Drafts never invent prices, deadlines, or promises. Edit every line before you send.
                              </p>
                            </div>

                            {draftError && (
                              <div role="alert" className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border-2 border-poster-red bg-cream-card px-4 py-3 text-sm font-semibold text-poster-red-dark">
                                <span>{draftError}</span>
                                <button type="button" onClick={() => void handleDraftReply()} className="rounded-full border-2 border-espresso bg-cream px-4 py-1.5 text-xs font-bold cursor-pointer hover:bg-cream-deep">
                                  Retry
                                </button>
                              </div>
                            )}

                            {draft && draftReference && (
                              <div className="mt-4 rounded-lg border-2 border-espresso bg-cream-card p-4">
                                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-cobalt">Editable draft</p>
                                <div className="mt-2">
                                  <label htmlFor="draft-to" className="text-xs font-bold text-espresso">
                                    Recipient
                                  </label>
                                  <input
                                    id="draft-to"
                                    type="email"
                                    value={draft.to}
                                    onChange={(event) => updateDraft({ to: event.target.value })}
                                    placeholder="client@example.com"
                                    className="mt-1 w-full rounded-lg border-2 border-espresso bg-cream px-3 py-2 text-sm text-espresso"
                                  />
                                </div>
                                <div className="mt-2">
                                  <label htmlFor="draft-subject" className="text-xs font-bold text-espresso">
                                    Subject
                                  </label>
                                  <input
                                    id="draft-subject"
                                    type="text"
                                    maxLength={300}
                                    value={draft.subject}
                                    onChange={(event) => updateDraft({ subject: event.target.value })}
                                    className="mt-1 w-full rounded-lg border-2 border-espresso bg-cream px-3 py-2 text-sm text-espresso"
                                  />
                                </div>
                                <div className="mt-2">
                                  <label htmlFor="draft-body" className="text-xs font-bold text-espresso">
                                    Message
                                  </label>
                                  <textarea
                                    id="draft-body"
                                    rows={10}
                                    maxLength={20000}
                                    value={draft.body}
                                    onChange={(event) => updateDraft({ body: event.target.value })}
                                    className="mt-1 w-full resize-y rounded-lg border-2 border-espresso bg-cream px-3 py-2 text-sm leading-relaxed text-espresso"
                                  />
                                </div>
                                <p className="mt-1 text-right font-mono text-[11px] text-espresso-faint">
                                  {draft.body.length.toLocaleString()} / 20,000 chars
                                </p>
                                <p className="mt-1 text-[11px] text-espresso-muted">
                                  Replying to {draftReference.replyToFrom || 'the last message'} in “{draftReference.subject}”.
                                </p>

                                <div className="mt-3">
                                  <button
                                    type="button"
                                    onClick={handleOpenConfirm}
                                    disabled={!draftIsSendable || sending}
                                    className="inline-flex items-center gap-2 rounded-full border-2 border-espresso bg-poster-red px-5 py-2.5 text-sm font-bold text-cream poster-card-shadow cursor-pointer transition-colors hover:bg-poster-red-dark disabled:opacity-50 disabled:cursor-not-allowed"
                                  >
                                    <Send className="h-4 w-4" aria-hidden="true" />
                                    Review and send…
                                  </button>
                                  {!draftIsSendable && (
                                    <p className="mt-1.5 text-[11px] font-semibold text-poster-red-dark">
                                      Add a valid recipient, subject, and message before sending.
                                    </p>
                                  )}
                                </div>

                                {confirmOpen && (
                                  <div
                                    role="dialog"
                                    aria-modal="false"
                                    aria-label="Confirm sending the reply"
                                    className="mt-4 rounded-lg border-2 border-poster-red bg-cream p-4"
                                  >
                                    <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-poster-red-dark">
                                      Final confirmation · nothing has been sent yet
                                    </p>
                                    <dl className="mt-2 space-y-1.5 text-sm">
                                      <div className="flex gap-2">
                                        <dt className="w-24 shrink-0 font-bold text-espresso">From account</dt>
                                        <dd className="break-all text-espresso">{detail.accountEmail}</dd>
                                      </div>
                                      <div className="flex gap-2">
                                        <dt className="w-24 shrink-0 font-bold text-espresso">Recipient</dt>
                                        <dd className="break-all font-semibold text-cobalt">{draft.to.trim() || '(missing)'}</dd>
                                      </div>
                                      <div className="flex gap-2">
                                        <dt className="w-24 shrink-0 font-bold text-espresso">Subject</dt>
                                        <dd className="break-words text-espresso">{draft.subject.trim() || '(missing)'}</dd>
                                      </div>
                                      <div className="flex gap-2">
                                        <dt className="w-24 shrink-0 font-bold text-espresso">Conversation</dt>
                                        <dd className="break-words text-espresso-muted">
                                          {draftReference.subject} · reply to {draftReference.replyToFrom || 'last message'}
                                          {draftReference.replyToDate ? ` (${formatDate(draftReference.replyToDate)})` : ''}
                                        </dd>
                                      </div>
                                    </dl>
                                    <div className="mt-2 max-h-64 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-espresso/25 bg-cream-card px-3 py-2 text-sm leading-relaxed text-espresso">
                                      {draft.body.trim()}
                                    </div>
                                    <div className="mt-3 flex flex-wrap items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() => void handleConfirmSend()}
                                        disabled={sending || !draftIsSendable}
                                        className="inline-flex items-center gap-2 rounded-full border-2 border-espresso bg-poster-red px-5 py-2 text-sm font-bold text-cream cursor-pointer transition-colors hover:bg-poster-red-dark disabled:opacity-50 disabled:cursor-not-allowed"
                                      >
                                        {sending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
                                        {sending ? 'Sending…' : 'Confirm and send'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmOpen(false)}
                                        disabled={sending}
                                        className="rounded-full border-2 border-espresso bg-cream-card px-4 py-2 text-sm font-bold text-espresso cursor-pointer hover:bg-cream-deep disabled:opacity-50"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                    {sendError && (
                                      <p role="alert" className="mt-2 rounded-lg border-2 border-poster-red bg-cream-card px-3 py-2 text-sm font-semibold text-poster-red-dark">
                                        {sendError}
                                      </p>
                                    )}
                                  </div>
                                )}

                                {sendSuccess && (
                                  <p role="status" className="mt-3 flex items-start gap-2 rounded-lg border-2 border-cobalt bg-cream px-3 py-2 text-sm font-semibold text-cobalt">
                                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                                    {sendSuccess}
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </motion.section>
        )}
      </div>
    </main>
  );
}
