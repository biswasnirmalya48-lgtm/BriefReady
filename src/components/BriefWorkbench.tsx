import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, Bookmark, Copy, Download, RefreshCw } from 'lucide-react';
import { FIELD_LIMITS, countByStatus, splitSourceForHighlight } from '../lib/briefSchema';
import type {
  ClientQuestion,
  DeliverableItem,
  ProjectBrief,
  RequirementItem,
  WorkbenchTab,
} from '../types/brief';
import { DeliverablesTab } from './DeliverablesTab';
import { ErrorBoundary } from './ErrorBoundary';
import { PosterEdgeMotion } from './PosterEdgeMotion';
import { QuestionsTab } from './QuestionsTab';
import { RequirementsTab } from './RequirementsTab';

interface BriefWorkbenchProps {
  brief: ProjectBrief;
  isSaved: boolean;
  onBackToInput: () => void;
  onUpdateMeta: (patch: { title?: string; summary?: string }) => void;
  onUpdateReq: (id: string, patch: Partial<RequirementItem>) => void;
  onDeleteReq: (id: string) => void;
  onAddReq: (item: Omit<RequirementItem, 'id'>) => void;
  onUpdateDeliverable: (id: string, patch: Partial<DeliverableItem>) => void;
  onDeleteDeliverable: (id: string) => void;
  onAddDeliverable: (item: Omit<DeliverableItem, 'id'>) => void;
  onUpdateQuestion: (id: string, patch: Partial<ClientQuestion>) => void;
  onDeleteQuestion: (id: string) => void;
  onAddQuestion: (item: Omit<ClientQuestion, 'id'>) => void;
  onReanalyzeSource: (newText: string) => void;
  onCopyBrief: () => void;
  onCopyQuestions: () => void;
  onExportPdf: () => void;
  onSaveBrief: () => void;
}

export function BriefWorkbench({
  brief,
  isSaved,
  onBackToInput,
  onUpdateMeta,
  onUpdateReq,
  onDeleteReq,
  onAddReq,
  onUpdateDeliverable,
  onDeleteDeliverable,
  onAddDeliverable,
  onUpdateQuestion,
  onDeleteQuestion,
  onAddQuestion,
  onReanalyzeSource,
  onCopyBrief,
  onCopyQuestions,
  onExportPdf,
  onSaveBrief,
}: BriefWorkbenchProps) {
  const [activeTab, setActiveTab] = useState<WorkbenchTab>('requirements');
  const [activeReqId, setActiveReqId] = useState<string | null>(() => {
    const firstWithEvidence = brief.requirements.find((r) => r.evidence);
    return firstWithEvidence?.id ?? null;
  });
  const [editingSource, setEditingSource] = useState(false);
  const [draftSource, setDraftSource] = useState(brief.sourceText);
  const summaryRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = summaryRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [brief.summary]);

  useEffect(() => {
    if (activeReqId && !brief.requirements.some((r) => r.id === activeReqId)) {
      setActiveReqId(null);
    }
  }, [activeReqId, brief.requirements]);

  const counts = countByStatus(brief.requirements);
  const activeReq = brief.requirements.find((r) => r.id === activeReqId) ?? null;
  const sourceSegments = splitSourceForHighlight(brief.sourceText, activeReq?.evidence ?? null);
  const highlightClass =
    activeReq?.status === 'confirmed' ? 'brief-highlight-confirmed' : 'brief-highlight-unclear';
  const openQuestionsCount = brief.questions.filter((q) => !q.resolved).length;

  return (
    <main className="min-h-[calc(100vh-4rem)] bg-poster-red">
      {/* Top Cream Brief Title Banner */}
      <section className="border-b-2 border-espresso bg-cream px-4 py-6 sm:px-8 sm:py-8">
        <div className="mx-auto max-w-[1280px]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={onBackToInput}
              className="inline-flex items-center gap-1.5 rounded-full border-2 border-espresso bg-cream-card px-3.5 py-1.5 text-xs font-bold text-espresso hover:bg-cream-deep transition-colors cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Back to input</span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <motion.button
                type="button"
                onClick={onSaveBrief}
                whileHover={{ y: -2, scale: 1.03 }}
                whileTap={{ scale: 0.96 }}
                className="inline-flex items-center gap-1.5 rounded-full border-2 border-espresso bg-cream-card px-4 py-2 text-xs font-bold text-espresso poster-card-shadow hover:bg-cream-deep cursor-pointer whitespace-nowrap shrink-0"
              >
                <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isSaved ? 'Saved' : 'Save'}</span>
              </motion.button>
              <motion.button
                type="button"
                onClick={onCopyBrief}
                whileHover={{ y: -2, scale: 1.03 }}
                whileTap={{ scale: 0.96 }}
                className="inline-flex items-center gap-1.5 rounded-full border-2 border-espresso bg-cream-card px-4 py-2 text-xs font-bold text-espresso poster-card-shadow hover:bg-cream-deep cursor-pointer whitespace-nowrap shrink-0"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Copy brief</span>
              </motion.button>
              <motion.button
                type="button"
                onClick={onExportPdf}
                whileHover={{ y: -2, scale: 1.03 }}
                whileTap={{ scale: 0.96 }}
                className="inline-flex items-center gap-1.5 rounded-full border-2 border-espresso bg-cobalt px-4.5 py-2 text-xs font-bold text-cream poster-shadow-cobalt hover:bg-cobalt-dark cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Export PDF</span>
              </motion.button>
            </div>
          </div>

          <div className="mt-5 max-w-[840px]">
            <input
              type="text"
              value={brief.title}
              maxLength={FIELD_LIMITS.briefTitle}
              onChange={(e) => onUpdateMeta({ title: e.target.value })}
              placeholder="Project brief title"
              aria-label="Brief title"
              className="w-full bg-transparent font-serif italic text-[clamp(1.85rem,4vw,3rem)] font-bold leading-tight text-cobalt placeholder:text-cobalt/45 focus:outline-none focus:underline focus:decoration-poster-red focus:underline-offset-8"
            />
            <textarea
              ref={summaryRef}
              rows={2}
              value={brief.summary}
              maxLength={FIELD_LIMITS.briefSummary}
              onChange={(e) => onUpdateMeta({ summary: e.target.value })}
              placeholder="Add a brief summary describing what the client asked for..."
              aria-label="Brief summary"
              className="mt-2 w-full resize-none overflow-hidden bg-transparent text-sm leading-relaxed text-espresso-muted placeholder:text-espresso-faint focus:outline-none sm:text-[15px]"
            />
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2 font-mono text-xs font-bold tabular-nums">
            <span className="rounded-full bg-poster-red px-3 py-1 text-cream">
              {counts.confirmed} confirmed
            </span>
            <span className="rounded-full bg-cobalt px-3 py-1 text-cream">
              {counts.unclear} unclear
            </span>
            <span className="rounded-full bg-espresso px-3 py-1 text-cream">
              {counts.missing} missing
            </span>
            <span className="px-2 text-espresso-muted">
              {brief.deliverables.length} deliverables · {openQuestionsCount} open questions
            </span>
          </div>
        </div>
      </section>

      {/* Dramatic Vermilion Red Two-Pane Ticket Workbench */}
      <div className="relative overflow-hidden">
        <PosterEdgeMotion tone="red" />
        <div className="relative z-10 mx-auto max-w-[1280px] px-4 py-8 sm:px-10 sm:py-12">
        <div className="grid grid-cols-1 gap-7 lg:grid-cols-12 lg:items-start">
          {/* Left Pane: Source Request Card */}
          <motion.aside
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 220, damping: 24 }}
            aria-label="Pasted project request"
            className="overflow-hidden rounded-xl border-2 border-espresso bg-cream-card poster-shadow lg:sticky lg:top-24 lg:col-span-4"
            style={{ '--notch-bg': '#D82B1E' } as React.CSSProperties}
          >
            <div className="ticket-notch-left ticket-notch-right flex items-center justify-between border-b-2 border-dashed border-poster-red/45 px-5 py-3.5">
              <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-cobalt">
                Source request
              </h2>
              <button
                type="button"
                onClick={() => {
                  setDraftSource(brief.sourceText);
                  setEditingSource((prev) => !prev);
                }}
                className="text-xs font-bold text-poster-red underline underline-offset-4 hover:text-espresso transition-colors cursor-pointer"
              >
                {editingSource ? 'Cancel' : 'Edit & re-analyze'}
              </button>
            </div>

            <div className="p-5">
              {editingSource ? (
                <div className="space-y-3">
                  <textarea
                    rows={8}
                    value={draftSource}
                    maxLength={FIELD_LIMITS.sourceText}
                    onChange={(e) => setDraftSource(e.target.value)}
                    placeholder="Paste or edit the client request here..."
                    aria-label="Edit source project request"
                    className="w-full rounded-lg border-2 border-espresso bg-cream p-3 text-sm leading-relaxed text-espresso focus:border-cobalt focus:outline-none"
                  />
                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.97 }}
                    onClick={() => {
                      setEditingSource(false);
                      onReanalyzeSource(draftSource);
                    }}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-full border-2 border-espresso bg-cobalt px-4 py-2.5 text-xs font-bold text-cream poster-shadow-cobalt hover:bg-cobalt-dark transition-colors cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    Re-analyze request
                  </motion.button>
                </div>
              ) : (
                <>
                  {brief.sourceText ? (
                    <p className="whitespace-pre-wrap text-[15px] leading-[1.75] text-espresso">
                      {sourceSegments.map((seg, i) =>
                        seg.highlighted ? (
                          <mark key={i} className={highlightClass}>
                            {seg.text}
                          </mark>
                        ) : (
                          <span key={i}>{seg.text}</span>
                        ),
                      )}
                    </p>
                  ) : (
                    <p className="text-sm italic text-espresso-faint">
                      No source text attached to this blank brief. Click “Edit &amp; re-analyze” to
                      paste a client request anytime.
                    </p>
                  )}

                  <div className="mt-5 border-t-2 border-dashed border-poster-red/35 pt-3 text-xs text-espresso-muted">
                    {activeReq?.evidence ? (
                      <p>
                        Highlighting{' '}
                        <span className="font-bold text-espresso">{activeReq.title}</span>{' '}
                        ({activeReq.status}).
                      </p>
                    ) : (
                      <p>
                        Hover, focus, or click any Confirmed or Unclear item to highlight its exact
                        words here.
                      </p>
                    )}
                  </div>
                </>
              )}
            </div>
          </motion.aside>

          {/* Right Pane: Structured Brief Ticket Card */}
          <motion.section
            initial={{ opacity: 0, y: 28 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 210, damping: 24, delay: 0.06 }}
            aria-label="Structured brief"
            className="overflow-hidden rounded-xl border-2 border-espresso bg-cream-card poster-shadow lg:col-span-8"
            style={{ '--notch-bg': '#D82B1E' } as React.CSSProperties}
          >
            {/* Spring-animated tab bar */}
            <div
              role="tablist"
              aria-label="Brief sections"
              className="ticket-notch-left ticket-notch-right flex items-center gap-2 border-b-2 border-dashed border-poster-red/45 bg-cream px-4 py-3 overflow-x-auto sm:gap-3 sm:px-7"
            >
              {(
                [
                  { id: 'requirements', label: 'Requirements', count: brief.requirements.length },
                  { id: 'deliverables', label: 'Deliverables', count: brief.deliverables.length },
                  { id: 'questions', label: 'Questions', count: brief.questions.length },
                ] as const
              ).map((tab) => {
                const isSelected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setActiveTab(tab.id)}
                    className={`relative rounded-full px-3.5 py-2 text-[13px] font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors sm:px-4 sm:text-sm ${
                      isSelected ? 'text-cream' : 'text-espresso hover:text-cobalt'
                    }`}
                  >
                    {isSelected && (
                      <motion.span
                        layoutId="workbench-active-tab"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="absolute inset-0 rounded-full bg-cobalt"
                      />
                    )}
                    <span className="relative z-10 inline-flex items-center gap-1.5">
                      <span>{tab.label}</span>
                      <span className="font-mono text-[11px] opacity-85 tabular-nums">
                        {tab.count}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="p-4 sm:p-7">
              <ErrorBoundary
                resetKey={`${brief.id}-${activeTab}`}
                fallbackTitle="Unable to display this section"
                fallbackMessage="An unexpected error occurred while rendering this tab. Try switching tabs or returning to your saved briefs."
                resetLabel="Switch to Requirements"
                onReset={() => setActiveTab('requirements')}
              >
              <AnimatePresence mode="wait">
                {activeTab === 'requirements' && (
                  <motion.div
                    key="tab-req"
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -14 }}
                    transition={{ type: 'spring', stiffness: 320, damping: 28 }}
                  >
                    <RequirementsTab
                      requirements={brief.requirements}
                      sourceText={brief.sourceText}
                      activeReqId={activeReqId}
                      onSelectReq={setActiveReqId}
                      onUpdateReq={onUpdateReq}
                      onDeleteReq={onDeleteReq}
                      onAddReq={onAddReq}
                    />
                  </motion.div>
                )}

                {activeTab === 'deliverables' && (
                  <motion.div
                    key="tab-deliv"
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -14 }}
                    transition={{ type: 'spring', stiffness: 320, damping: 28 }}
                  >
                    <DeliverablesTab
                      deliverables={brief.deliverables}
                      onUpdateDeliverable={onUpdateDeliverable}
                      onDeleteDeliverable={onDeleteDeliverable}
                      onAddDeliverable={onAddDeliverable}
                    />
                  </motion.div>
                )}

                {activeTab === 'questions' && (
                  <motion.div
                    key="tab-q"
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -14 }}
                    transition={{ type: 'spring', stiffness: 320, damping: 28 }}
                  >
                    <QuestionsTab
                      questions={brief.questions}
                      onCopyQuestions={onCopyQuestions}
                      onUpdateQuestion={onUpdateQuestion}
                      onDeleteQuestion={onDeleteQuestion}
                      onAddQuestion={onAddQuestion}
                    />
                  </motion.div>
                )}
              </AnimatePresence>
              </ErrorBoundary>
            </div>
          </motion.section>
        </div>
        </div>
      </div>

      {/* Deep Cobalt Bottom Strip */}
      <div className="border-t-2 border-espresso bg-cobalt px-4 py-4 text-cream sm:px-8">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-3 font-mono text-xs font-semibold tracking-[0.12em]">
          <span>EDITABLE WORKING BRIEF</span>
          <span>✦</span>
          <span>SAVED LOCALLY · EXPORT READY</span>
        </div>
      </div>
    </main>
  );
}
