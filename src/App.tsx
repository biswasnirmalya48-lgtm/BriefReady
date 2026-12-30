import { useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { AnalyzingState } from './components/AnalyzingState';
import { BriefWorkbench } from './components/BriefWorkbench';
import { HowItWorksView } from './components/HowItWorksView';
import { RequestInputView } from './components/RequestInputView';
import { SavedBriefsView } from './components/SavedBriefsView';
import { TopBar } from './components/TopBar';
import { formatBriefAsText, formatQuestionsAsText } from './lib/briefSchema';
import { exportBriefToPdf } from './lib/exportPdf';
import {
  deleteBriefFromStorage,
  loadSavedBriefs,
  renameBriefInStorage,
  saveBriefToStorage,
} from './lib/storage';
import type {
  AppView,
  ClientQuestion,
  DeliverableItem,
  ProjectBrief,
  RequirementItem,
} from './types/brief';

function makeLocalId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('workspace');
  const [requestText, setRequestText] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedBriefs, setSavedBriefs] = useState<ProjectBrief[]>(() => loadSavedBriefs());
  const [activeBrief, setActiveBrief] = useState<ProjectBrief | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [toast]);

  const showToast = (message: string) => setToast(message);

  const isCurrentBriefSaved = Boolean(
    activeBrief && savedBriefs.some((b) => b.id === activeBrief.id),
  );

  // Persist edits automatically when the active brief is already saved
  const updateActiveBrief = (updater: (prev: ProjectBrief) => ProjectBrief) => {
    setActiveBrief((prev) => {
      if (!prev) return prev;
      const next = { ...updater(prev), updatedAt: new Date().toISOString() };
      if (savedBriefs.some((b) => b.id === prev.id)) {
        const persisted = saveBriefToStorage(next);
        setSavedBriefs(persisted);
      }
      return next;
    });
  };

  const runAnalysis = async (textToAnalyze: string) => {
    const trimmed = textToAnalyze.trim();
    if (!trimmed) {
      setError('Paste a project request before analyzing.');
      return;
    }
    if (trimmed.length < 10) {
      setError('Please enter at least a short sentence describing the project request.');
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
        body: JSON.stringify({ text: trimmed }),
        signal: controller.signal,
      });

      const data = (await response.json().catch(() => ({}))) as {
        brief?: ProjectBrief;
        error?: string;
      };

      if (!response.ok || !data.brief) {
        setError(data.error || 'Could not analyze the request. Please try again.');
        setIsAnalyzing(false);
        return;
      }

      setActiveBrief(data.brief);
      const nextSaved = saveBriefToStorage(data.brief);
      setSavedBriefs(nextSaved);
      showToast('Brief ready and saved locally.');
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
    const blank: ProjectBrief = {
      id: makeLocalId('brief'),
      title: 'Untitled Brief',
      summary: '',
      sourceText: requestText.trim(),
      requirements: [],
      deliverables: [],
      questions: [],
      createdAt: now,
      updatedAt: now,
    };
    setActiveBrief(blank);
    setError(null);
    setActiveView('workspace');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNewBrief = () => {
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
    if (!activeBrief) return;
    try {
      exportBriefToPdf(activeBrief);
      showToast('PDF downloaded.');
    } catch {
      showToast('Failed to generate PDF.');
    }
  };

  const handleSaveBrief = () => {
    if (!activeBrief) return;
    const next = saveBriefToStorage(activeBrief);
    setSavedBriefs(next);
    showToast('Brief saved in this browser.');
  };

  const handleOpenSavedBrief = (brief: ProjectBrief) => {
    setActiveBrief(brief);
    setRequestText(brief.sourceText);
    setError(null);
    setActiveView('workspace');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDeleteSavedBrief = (id: string) => {
    const next = deleteBriefFromStorage(id);
    setSavedBriefs(next);
    if (activeBrief?.id === id) {
      setActiveBrief(null);
    }
    showToast('Brief deleted.');
  };

  const handleRenameSavedBrief = (id: string, newTitle: string) => {
    const next = renameBriefInStorage(id, newTitle);
    setSavedBriefs(next);
    if (activeBrief?.id === id) {
      setActiveBrief((prev) => (prev ? { ...prev, title: newTitle } : prev));
    }
  };

  const pageKey =
    activeView === 'saved'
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

              {activeView === 'workspace' && isAnalyzing && <AnalyzingState />}

              {activeView === 'workspace' && !isAnalyzing && !activeBrief && (
                <RequestInputView
                  value={requestText}
                  error={error}
                  onChange={(next) => {
                    setRequestText(next);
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
                    setRequestText(activeBrief.sourceText);
                    setActiveBrief(null);
                    setError(null);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  onUpdateMeta={(patch) =>
                    updateActiveBrief((prev) => ({
                      ...prev,
                      ...patch,
                    }))
                  }
                  onUpdateReq={(id, patch) =>
                    updateActiveBrief((prev) => ({
                      ...prev,
                      requirements: prev.requirements.map((r) =>
                        r.id === id ? { ...r, ...patch } : r,
                      ),
                    }))
                  }
                  onDeleteReq={(id) =>
                    updateActiveBrief((prev) => ({
                      ...prev,
                      requirements: prev.requirements.filter((r) => r.id !== id),
                    }))
                  }
                  onAddReq={(item: Omit<RequirementItem, 'id'>) =>
                    updateActiveBrief((prev) => ({
                      ...prev,
                      requirements: [...prev.requirements, { ...item, id: makeLocalId('req') }],
                    }))
                  }
                  onUpdateDeliverable={(id, patch) =>
                    updateActiveBrief((prev) => ({
                      ...prev,
                      deliverables: prev.deliverables.map((d) =>
                        d.id === id ? { ...d, ...patch } : d,
                      ),
                    }))
                  }
                  onDeleteDeliverable={(id) =>
                    updateActiveBrief((prev) => ({
                      ...prev,
                      deliverables: prev.deliverables.filter((d) => d.id !== id),
                    }))
                  }
                  onAddDeliverable={(item: Omit<DeliverableItem, 'id'>) =>
                    updateActiveBrief((prev) => ({
                      ...prev,
                      deliverables: [
                        ...prev.deliverables,
                        { ...item, id: makeLocalId('deliv') },
                      ],
                    }))
                  }
                  onUpdateQuestion={(id, patch) =>
                    updateActiveBrief((prev) => ({
                      ...prev,
                      questions: prev.questions.map((q) => (q.id === id ? { ...q, ...patch } : q)),
                    }))
                  }
                  onDeleteQuestion={(id) =>
                    updateActiveBrief((prev) => ({
                      ...prev,
                      questions: prev.questions.filter((q) => q.id !== id),
                    }))
                  }
                  onAddQuestion={(item: Omit<ClientQuestion, 'id'>) =>
                    updateActiveBrief((prev) => ({
                      ...prev,
                      questions: [...prev.questions, { ...item, id: makeLocalId('q') }],
                    }))
                  }
                  onReanalyzeSource={(newText) => {
                    setRequestText(newText);
                    void runAnalysis(newText);
                  }}
                  onCopyBrief={() => void handleCopyText(formatBriefAsText(activeBrief), 'Brief')}
                  onCopyQuestions={() =>
                    void handleCopyText(formatQuestionsAsText(activeBrief), 'Client questions')
                  }
                  onExportPdf={handleExportPdf}
                  onSaveBrief={handleSaveBrief}
                />
              )}
            </motion.div>
          </AnimatePresence>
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
