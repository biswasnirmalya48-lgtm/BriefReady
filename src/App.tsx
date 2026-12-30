import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { AnalyzingState } from './components/AnalyzingState';
import { BriefWorkbench } from './components/BriefWorkbench';
import { EmailAssistantView } from './components/EmailAssistantView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HowItWorksView } from './components/HowItWorksView';
import { RequestInputView } from './components/RequestInputView';
import { SavedBriefsView } from './components/SavedBriefsView';
import { TopBar } from './components/TopBar';
import {
  FIELD_LIMITS,
  formatBriefAsText,
  formatQuestionsAsText,
  generateUniqueId,
  stripControlChars,
} from './lib/briefSchema';
import { exportBriefToPdf } from './lib/exportPdf';
import {
  deleteBriefResult,
  loadSavedBriefs,
  normalizeStoredBrief,
  renameBriefResult,
  saveBriefResult,
} from './lib/storage';
import type {
  AppView,
  ClientQuestion,
  DeliverableItem,
  ProjectBrief,
  RequirementItem,
} from './types/brief';

/**
 * Strips potentially sensitive or internal details from error strings before displaying in the UI.
 */
function sanitizeUiErrorMessage(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = stripControlChars(raw, false).trim().slice(0, 220);
  if (!cleaned) return fallback;
  if (
    /AIza[0-9A-Za-z_-]{10,}|\b[A-Z][A-Z0-9_]{2,}_(API_KEY|SECRET|TOKEN|URL)\b|stack\s*trace|\bat\s+\S+\s+\(/i.test(
      cleaned,
    )
  ) {
    return fallback;
  }
  return cleaned;
}

export default function App() {
  const [activeView, setActiveView] = useState<AppView>(() => {
    // OAuth callbacks redirect back with ?email=connected or ?email=error.
    if (typeof window !== 'undefined') {
      const result = new URLSearchParams(window.location.search).get('email');
      if (result === 'connected' || result === 'error') return 'email';
    }
    return 'workspace';
  });
  const [requestText, setRequestText] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedBriefs, setSavedBriefs] = useState<ProjectBrief[]>(() => loadSavedBriefs());
  const [activeBrief, setActiveBrief] = useState<ProjectBrief | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const activeBriefRef = useRef<ProjectBrief | null>(activeBrief);
  const savedBriefsRef = useRef<ProjectBrief[]>(savedBriefs);
  activeBriefRef.current = activeBrief;
  savedBriefsRef.current = savedBriefs;

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [toast]);

  const showToast = (message: string) => setToast(message);

  const isCurrentBriefSaved = Boolean(
    activeBrief && savedBriefs.some((b) => b.id === activeBrief.id),
  );

  // Compute brief updates synchronously outside React state updaters to prevent
  // stale closures, side effects in updaters, and copy/export drift on rapid edits.
  const updateActiveBrief = (updater: (prev: ProjectBrief) => ProjectBrief) => {
    const current = activeBriefRef.current;
    if (!current) return;

    const candidate = updater(current);
    const next: ProjectBrief = {
      ...candidate,
      id: current.id,
      createdAt: current.createdAt,
      updatedAt: new Date().toISOString(),
    };

    activeBriefRef.current = next;
    setActiveBrief(next);

    if (savedBriefsRef.current.some((b) => b.id === current.id)) {
      const result = saveBriefResult(next);
      savedBriefsRef.current = result.briefs;
      setSavedBriefs(result.briefs);
      if (!result.ok && result.error) {
        showToast(result.error);
      }
    }
  };

  const runAnalysis = async (textToAnalyze: string) => {
    const cleaned = stripControlChars(textToAnalyze, true).trim();
    if (!cleaned) {
      setError('Paste a project request before analyzing.');
      return;
    }
    if (cleaned.length < 10) {
      setError('Please enter at least a short sentence describing the project request.');
      return;
    }
    if (cleaned.length > FIELD_LIMITS.sourceText) {
      setError(`Please keep the request under ${FIELD_LIMITS.sourceText.toLocaleString()} characters.`);
      return;
    }

    setError(null);
    setActiveView('workspace');
    setIsAnalyzing(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 30000);

    try {
      const response = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: cleaned }),
        signal: controller.signal,
      });

      const data = (await response.json().catch(() => ({}))) as {
        brief?: unknown;
        error?: unknown;
      };

      if (!response.ok || !data.brief) {
        setError(
          sanitizeUiErrorMessage(data.error, 'Could not analyze the request. Please try again.'),
        );
        return;
      }

      // Defense-in-depth: validate the server payload client-side before rendering or storing
      const validated = normalizeStoredBrief(data.brief);
      if (!validated) {
        setError('Received an unexpected response format. Please try again.');
        return;
      }

      activeBriefRef.current = validated;
      setActiveBrief(validated);
      const saveResult = saveBriefResult(validated);
      savedBriefsRef.current = saveResult.briefs;
      setSavedBriefs(saveResult.briefs);
      showToast(
        saveResult.ok
          ? 'Brief ready and saved locally.'
          : saveResult.error || 'Brief ready, but could not be saved locally.',
      );
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        setError('Analysis took too long and timed out. Please try again.');
      } else {
        setError('Network error while contacting the analysis server. Please try again.');
      }
    } finally {
      window.clearTimeout(timeoutId);
      setIsAnalyzing(false);
    }
  };

  const handleCreateBlankBrief = () => {
    const now = new Date().toISOString();
    const existingBriefIds = new Set(savedBriefsRef.current.map((b) => b.id));
    const blank: ProjectBrief = {
      id: generateUniqueId('brief', existingBriefIds),
      title: 'Untitled Brief',
      summary: '',
      sourceText: stripControlChars(requestText, true).trim().slice(0, FIELD_LIMITS.sourceText),
      requirements: [],
      deliverables: [],
      questions: [],
      createdAt: now,
      updatedAt: now,
    };
    activeBriefRef.current = blank;
    setActiveBrief(blank);
    setError(null);
    setActiveView('workspace');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNewBrief = () => {
    activeBriefRef.current = null;
    setActiveBrief(null);
    setRequestText('');
    setError(null);
    setActiveView('workspace');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNavigate = (view: AppView) => {
    setActiveView(view);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCopyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`${label} copied to clipboard.`);
    } catch {
      showToast('Could not access clipboard. Please copy manually.');
    }
  };

  const handleExportPdf = () => {
    const current = activeBriefRef.current;
    if (!current) return;
    try {
      exportBriefToPdf(current);
      showToast('PDF downloaded.');
    } catch {
      showToast('Failed to generate PDF.');
    }
  };

  const handleSaveBrief = () => {
    const current = activeBriefRef.current;
    if (!current) return;
    const result = saveBriefResult(current);
    savedBriefsRef.current = result.briefs;
    setSavedBriefs(result.briefs);
    showToast(result.ok ? 'Brief saved in this browser.' : result.error || 'Could not save brief.');
  };

  const handleOpenSavedBrief = (brief: ProjectBrief) => {
    const validated = normalizeStoredBrief(brief);
    if (!validated) {
      showToast('This saved brief could not be opened because its data is invalid.');
      return;
    }
    activeBriefRef.current = validated;
    setActiveBrief(validated);
    setRequestText(validated.sourceText);
    setError(null);
    setActiveView('workspace');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDeleteSavedBrief = (id: string) => {
    const result = deleteBriefResult(id);
    savedBriefsRef.current = result.briefs;
    setSavedBriefs(result.briefs);
    if (activeBriefRef.current?.id === id) {
      activeBriefRef.current = null;
      setActiveBrief(null);
    }
    showToast(result.ok ? 'Brief deleted.' : result.error || 'Brief removed for this session.');
  };

  const handleRenameSavedBrief = (id: string, newTitle: string) => {
    const result = renameBriefResult(id, newTitle);
    savedBriefsRef.current = result.briefs;
    setSavedBriefs(result.briefs);
    if (!result.ok) {
      if (result.error) showToast(result.error);
      return;
    }
    if (activeBriefRef.current?.id === id && result.title) {
      const updated = {
        ...activeBriefRef.current,
        title: result.title,
        updatedAt: new Date().toISOString(),
      };
      activeBriefRef.current = updated;
      setActiveBrief(updated);
    }
  };

  const pageKey =
    activeView === 'email'
      ? 'view-email'
      : activeView === 'saved'
        ? 'view-saved'
        : activeView === 'how-it-works'
          ? 'view-guide'
          : isAnalyzing
            ? 'view-analyzing'
            : activeBrief
              ? `view-brief-${activeBrief.id}`
              : 'view-input';

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen flex flex-col bg-cream text-espresso">
        <TopBar
          activeView={activeView}
          savedCount={savedBriefs.length}
          onNavigate={handleNavigate}
          onNewBrief={handleNewBrief}
        />

        <div className="flex-1">
          <ErrorBoundary
            resetKey={pageKey}
            fallbackTitle="Unable to display this view"
            fallbackMessage="An unexpected error occurred while rendering this section. Your saved briefs are unaffected."
            resetLabel="Return to Workspace"
            onReset={handleNewBrief}
          >
            <AnimatePresence mode="wait">
              <motion.div
                key={pageKey}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              >
                {activeView === 'saved' && (
                  <SavedBriefsView
                    briefs={savedBriefs}
                    activeBriefId={activeBrief?.id ?? null}
                    onOpenBrief={handleOpenSavedBrief}
                    onDeleteBrief={handleDeleteSavedBrief}
                    onRenameBrief={handleRenameSavedBrief}
                    onNewBrief={handleNewBrief}
                    onCreateBlank={handleCreateBlankBrief}
                  />
                )}

                {activeView === 'how-it-works' && (
                  <HowItWorksView onStartBrief={() => handleNavigate('workspace')} />
                )}

                {activeView === 'email' && (
                  <EmailAssistantView brief={activeBrief} onToast={showToast} />
                )}

                {activeView === 'workspace' && isAnalyzing && <AnalyzingState />}

                {activeView === 'workspace' && !isAnalyzing && !activeBrief && (
                  <RequestInputView
                    value={requestText}
                    error={error}
                    onChange={(next) => {
                      setRequestText(stripControlChars(next, true).slice(0, FIELD_LIMITS.sourceText));
                      if (error) setError(null);
                    }}
                    onAnalyze={() => void runAnalysis(requestText)}
                    onCreateBlank={handleCreateBlankBrief}
                  />
                )}

                {activeView === 'workspace' && !isAnalyzing && activeBrief && (
                  <BriefWorkbench
                    brief={activeBrief}
                    isSaved={isCurrentBriefSaved}
                    onBackToInput={() => {
                      setRequestText(activeBriefRef.current?.sourceText ?? '');
                      activeBriefRef.current = null;
                      setActiveBrief(null);
                      setError(null);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    onUpdateMeta={(patch) =>
                      updateActiveBrief((prev) => ({
                        ...prev,
                        ...(patch.title !== undefined
                          ? { title: stripControlChars(patch.title, false).slice(0, FIELD_LIMITS.briefTitle) }
                          : {}),
                        ...(patch.summary !== undefined
                          ? { summary: stripControlChars(patch.summary, true).slice(0, FIELD_LIMITS.briefSummary) }
                          : {}),
                      }))
                    }
                    onUpdateReq={(id, patch) =>
                      updateActiveBrief((prev) => ({
                        ...prev,
                        requirements: prev.requirements.map((r) => {
                          if (r.id !== id) return r;
                          const nextStatus =
                            patch.status === 'confirmed' ||
                            patch.status === 'unclear' ||
                            patch.status === 'missing'
                              ? patch.status
                              : r.status;
                          return {
                            ...r,
                            ...patch,
                            id: r.id,
                            status: nextStatus,
                            title:
                              patch.title !== undefined
                                ? stripControlChars(patch.title, false).trim().slice(0, FIELD_LIMITS.reqTitle) ||
                                  r.title
                                : r.title,
                            category:
                              patch.category !== undefined
                                ? stripControlChars(patch.category, false).trim().slice(0, FIELD_LIMITS.reqCategory) ||
                                  'Scope'
                                : r.category,
                            note:
                              patch.note !== undefined
                                ? stripControlChars(patch.note, false).trim().slice(0, FIELD_LIMITS.reqNote)
                                : r.note,
                            evidence:
                              nextStatus === 'missing'
                                ? null
                                : patch.evidence !== undefined
                                  ? patch.evidence
                                    ? stripControlChars(patch.evidence, false).trim().slice(0, FIELD_LIMITS.reqEvidence)
                                    : null
                                  : r.evidence,
                            evidenceVerified:
                              nextStatus === 'missing'
                                ? false
                                : patch.evidenceVerified !== undefined
                                  ? Boolean(patch.evidenceVerified)
                                  : r.evidenceVerified,
                          };
                        }),
                      }))
                    }
                    onDeleteReq={(id) =>
                      updateActiveBrief((prev) => ({
                        ...prev,
                        requirements: prev.requirements.filter((r) => r.id !== id),
                      }))
                    }
                    onAddReq={(item: Omit<RequirementItem, 'id'>) =>
                      updateActiveBrief((prev) => {
                        if (prev.requirements.length >= FIELD_LIMITS.maxRequirements) {
                          showToast(`Maximum of ${FIELD_LIMITS.maxRequirements} requirements reached.`);
                          return prev;
                        }
                        const cleanTitle = stripControlChars(item.title, false)
                          .trim()
                          .slice(0, FIELD_LIMITS.reqTitle);
                        if (!cleanTitle) return prev;
                        const existingIds = new Set(prev.requirements.map((r) => r.id));
                        return {
                          ...prev,
                          requirements: [
                            ...prev.requirements,
                            {
                              id: generateUniqueId('req', existingIds),
                              title: cleanTitle,
                              status:
                                item.status === 'confirmed' ||
                                item.status === 'unclear' ||
                                item.status === 'missing'
                                  ? item.status
                                  : 'unclear',
                              category:
                                stripControlChars(item.category, false)
                                  .trim()
                                  .slice(0, FIELD_LIMITS.reqCategory) || 'Scope',
                              note: stripControlChars(item.note, false)
                                .trim()
                                .slice(0, FIELD_LIMITS.reqNote),
                              evidence:
                                item.status === 'missing' || !item.evidence
                                  ? null
                                  : stripControlChars(item.evidence, false)
                                      .trim()
                                      .slice(0, FIELD_LIMITS.reqEvidence),
                              evidenceVerified:
                                item.status === 'missing' ? false : Boolean(item.evidenceVerified),
                            },
                          ],
                        };
                      })
                    }
                    onUpdateDeliverable={(id, patch) =>
                      updateActiveBrief((prev) => ({
                        ...prev,
                        deliverables: prev.deliverables.map((d) => {
                          if (d.id !== id) return d;
                          return {
                            ...d,
                            ...patch,
                            id: d.id,
                            label:
                              patch.label !== undefined
                                ? stripControlChars(patch.label, false)
                                    .trim()
                                    .slice(0, FIELD_LIMITS.deliverableLabel) || d.label
                                : d.label,
                            status:
                              patch.status === 'confirmed' || patch.status === 'to_confirm'
                                ? patch.status
                                : d.status,
                            checked:
                              patch.checked !== undefined ? Boolean(patch.checked) : d.checked,
                          };
                        }),
                      }))
                    }
                    onDeleteDeliverable={(id) =>
                      updateActiveBrief((prev) => ({
                        ...prev,
                        deliverables: prev.deliverables.filter((d) => d.id !== id),
                      }))
                    }
                    onAddDeliverable={(item: Omit<DeliverableItem, 'id'>) =>
                      updateActiveBrief((prev) => {
                        if (prev.deliverables.length >= FIELD_LIMITS.maxDeliverables) {
                          showToast(`Maximum of ${FIELD_LIMITS.maxDeliverables} deliverables reached.`);
                          return prev;
                        }
                        const cleanLabel = stripControlChars(item.label, false)
                          .trim()
                          .slice(0, FIELD_LIMITS.deliverableLabel);
                        if (!cleanLabel) return prev;
                        const existingIds = new Set(prev.deliverables.map((d) => d.id));
                        return {
                          ...prev,
                          deliverables: [
                            ...prev.deliverables,
                            {
                              id: generateUniqueId('deliv', existingIds),
                              label: cleanLabel,
                              status: item.status === 'confirmed' ? 'confirmed' : 'to_confirm',
                              checked: Boolean(item.checked),
                            },
                          ],
                        };
                      })
                    }
                    onUpdateQuestion={(id, patch) =>
                      updateActiveBrief((prev) => ({
                        ...prev,
                        questions: prev.questions.map((q) => {
                          if (q.id !== id) return q;
                          return {
                            ...q,
                            ...patch,
                            id: q.id,
                            question:
                              patch.question !== undefined
                                ? stripControlChars(patch.question, false)
                                    .trim()
                                    .slice(0, FIELD_LIMITS.questionText) || q.question
                                : q.question,
                            priority:
                              patch.priority === 'high' ||
                              patch.priority === 'medium' ||
                              patch.priority === 'low'
                                ? patch.priority
                                : q.priority,
                            reason:
                              patch.reason !== undefined
                                ? stripControlChars(patch.reason, false)
                                    .trim()
                                    .slice(0, FIELD_LIMITS.questionReason)
                                : q.reason,
                            resolved:
                              patch.resolved !== undefined ? Boolean(patch.resolved) : q.resolved,
                          };
                        }),
                      }))
                    }
                    onDeleteQuestion={(id) =>
                      updateActiveBrief((prev) => ({
                        ...prev,
                        questions: prev.questions.filter((q) => q.id !== id),
                      }))
                    }
                    onAddQuestion={(item: Omit<ClientQuestion, 'id'>) =>
                      updateActiveBrief((prev) => {
                        if (prev.questions.length >= FIELD_LIMITS.maxQuestions) {
                          showToast(`Maximum of ${FIELD_LIMITS.maxQuestions} questions reached.`);
                          return prev;
                        }
                        const cleanQuestion = stripControlChars(item.question, false)
                          .trim()
                          .slice(0, FIELD_LIMITS.questionText);
                        if (!cleanQuestion) return prev;
                        const existingIds = new Set(prev.questions.map((q) => q.id));
                        return {
                          ...prev,
                          questions: [
                            ...prev.questions,
                            {
                              id: generateUniqueId('q', existingIds),
                              question: cleanQuestion,
                              priority:
                                item.priority === 'high' ||
                                item.priority === 'medium' ||
                                item.priority === 'low'
                                  ? item.priority
                                  : 'medium',
                              reason: stripControlChars(item.reason, false)
                                .trim()
                                .slice(0, FIELD_LIMITS.questionReason),
                              resolved: Boolean(item.resolved),
                            },
                          ],
                        };
                      })
                    }
                    onReanalyzeSource={(newText) => {
                      const cleaned = stripControlChars(newText, true).slice(
                        0,
                        FIELD_LIMITS.sourceText,
                      );
                      setRequestText(cleaned);
                      void runAnalysis(cleaned);
                    }}
                    onCopyBrief={() => {
                      const current = activeBriefRef.current;
                      if (current) void handleCopyText(formatBriefAsText(current), 'Brief');
                    }}
                    onCopyQuestions={() => {
                      const current = activeBriefRef.current;
                      if (current) {
                        void handleCopyText(formatQuestionsAsText(current), 'Client questions');
                      }
                    }}
                    onExportPdf={handleExportPdf}
                    onSaveBrief={handleSaveBrief}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </ErrorBoundary>
        </div>

        {/* Crisp animated toast */}
        <AnimatePresence>
          {toast && (
            <motion.div
              role="status"
              aria-live="polite"
              initial={{ opacity: 0, y: 20, scale: 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.92 }}
              transition={{ type: 'spring', stiffness: 420, damping: 28 }}
              className="fixed right-5 bottom-5 z-50 rounded-full border-2 border-espresso bg-cobalt px-5 py-2.5 text-xs font-bold text-cream poster-shadow-cobalt"
            >
              {toast}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
