import { useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowUpRight, Check, FilePlus2, Pencil, Trash2, X } from 'lucide-react';
import { FIELD_LIMITS, countByStatus, formatSafeDate } from '../lib/briefSchema';
import { PosterEdgeMotion } from './PosterEdgeMotion';
import type { ProjectBrief } from '../types/brief';

interface SavedBriefsViewProps {
  briefs: ProjectBrief[];
  activeBriefId: string | null;
  onOpenBrief: (brief: ProjectBrief) => void;
  onDeleteBrief: (id: string) => void;
  onRenameBrief: (id: string, newTitle: string) => void;
  onNewBrief: () => void;
  onCreateBlank: () => void;
}

export function SavedBriefsView({
  briefs,
  activeBriefId,
  onOpenBrief,
  onDeleteBrief,
  onRenameBrief,
  onNewBrief,
  onCreateBlank,
}: SavedBriefsViewProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');

  const startRename = (brief: ProjectBrief) => {
    setEditingId(brief.id);
    setDraftTitle(brief.title);
  };

  const commitRename = (id: string) => {
    if (draftTitle.trim()) {
      onRenameBrief(id, draftTitle.trim());
    }
    setEditingId(null);
  };

  return (
    <main className="relative min-h-[calc(100vh-4rem)] bg-poster-red px-4 py-12 sm:px-10 sm:py-16 overflow-hidden">
      <PosterEdgeMotion tone="red" />
      <div className="relative z-10 mx-auto max-w-[1000px]">
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: 'spring', stiffness: 220, damping: 22 }}
          className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between"
        >
          <div>
            <span className="font-mono text-xs font-semibold tracking-[0.18em] text-cream/85">
              LOCAL ARCHIVE · THIS BROWSER
            </span>
            <h1 className="mt-1 font-serif italic text-[clamp(2.2rem,5vw,3.5rem)] font-bold leading-none text-cream">
              Saved briefs
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <motion.button
              type="button"
              onClick={onCreateBlank}
              whileHover={{ y: -2, scale: 1.03 }}
              whileTap={{ scale: 0.96 }}
              className="inline-flex items-center gap-2 rounded-full border-2 border-espresso bg-cream-card px-4 py-2.5 text-xs font-bold text-espresso poster-card-shadow cursor-pointer hover:bg-cream-deep whitespace-nowrap shrink-0"
            >
              <FilePlus2 className="h-4 w-4 text-poster-red" aria-hidden="true" />
              Blank Brief
            </motion.button>
            <motion.button
              type="button"
              onClick={onNewBrief}
              whileHover={{ y: -2, scale: 1.03 }}
              whileTap={{ scale: 0.96 }}
              className="rounded-full border-2 border-espresso bg-cobalt px-5 py-2.5 text-xs font-bold text-cream poster-shadow-cobalt cursor-pointer hover:bg-cobalt-dark whitespace-nowrap shrink-0"
            >
              Analyze Request
            </motion.button>
          </div>
        </motion.div>

        {briefs.length === 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ type: 'spring', stiffness: 200, damping: 22, delay: 0.08 }}
            className="mt-10 rounded-xl border-2 border-espresso bg-cream-card px-6 py-14 text-center poster-shadow"
          >
            <h2 className="font-serif italic text-3xl font-bold text-cobalt">
              Nothing saved yet
            </h2>
            <p className="mx-auto mt-3 max-w-[46ch] text-sm leading-relaxed text-espresso-muted">
              No example or testing briefs are pre-loaded. Paste a real client request to analyze it,
              or start a blank brief directly.
            </p>
            <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
              <motion.button
                type="button"
                onClick={onNewBrief}
                whileHover={{ y: -2, scale: 1.04 }}
                whileTap={{ scale: 0.96 }}
                className="rounded-full border-2 border-espresso bg-cobalt px-6 py-3 text-sm font-bold text-cream poster-shadow-cobalt cursor-pointer hover:bg-cobalt-dark"
              >
                Analyze a request
              </motion.button>
              <motion.button
                type="button"
                onClick={onCreateBlank}
                whileHover={{ y: -2, scale: 1.04 }}
                whileTap={{ scale: 0.96 }}
                className="rounded-full border-2 border-espresso bg-cream px-5 py-3 text-sm font-bold text-espresso poster-card-shadow cursor-pointer hover:bg-cream-deep"
              >
                Create blank brief
              </motion.button>
            </div>
          </motion.div>
        ) : (
          <motion.ul
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 210, damping: 24, delay: 0.08 }}
            className="mt-9 overflow-hidden rounded-xl border-2 border-espresso bg-cream-card poster-shadow"
            style={{ '--notch-bg': '#D82B1E' } as React.CSSProperties}
          >
            {briefs.map((brief, idx) => {
              const counts = countByStatus(brief.requirements);
              const isEditing = editingId === brief.id;
              const isCurrent = brief.id === activeBriefId;
              const isLast = idx === briefs.length - 1;
              const updatedLabel = formatSafeDate(brief.updatedAt);

              return (
                <li
                  key={brief.id}
                  className={`flex flex-col gap-4 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-7 ${
                    !isLast ? 'ticket-notch-left ticket-notch-right border-b-2 border-dashed border-poster-red/45' : ''
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    {isEditing ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          maxLength={FIELD_LIMITS.briefTitle}
                          value={draftTitle}
                          onChange={(e) => setDraftTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitRename(brief.id);
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          aria-label={`Rename ${brief.title}`}
                          autoFocus
                          className="w-full max-w-sm rounded-lg border-2 border-cobalt bg-cream px-3 py-1.5 text-sm font-bold text-espresso focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => commitRename(brief.id)}
                          aria-label="Save title"
                          className="rounded-full bg-cobalt p-2 text-cream cursor-pointer"
                        >
                          <Check className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          aria-label="Cancel rename"
                          className="rounded-full p-2 text-espresso-muted hover:bg-cream-deep cursor-pointer"
                        >
                          <X className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onOpenBrief(brief)}
                        className="group text-left cursor-pointer"
                      >
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="font-serif text-xl font-bold text-cobalt group-hover:text-poster-red transition-colors">
                            {brief.title}
                          </span>
                          {isCurrent && (
                            <span className="rounded-full bg-cobalt px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase text-cream">
                              Open
                            </span>
                          )}
                        </div>
                        {brief.summary && (
                          <p className="mt-1 line-clamp-1 max-w-[60ch] text-sm text-espresso-muted">
                            {brief.summary}
                          </p>
                        )}
                      </button>
                    )}

                    <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[11px] font-semibold tabular-nums text-espresso-faint">
                      <span className="text-poster-red">{counts.confirmed} confirmed</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-cobalt">{counts.unclear} unclear</span>
                      <span aria-hidden="true">·</span>
                      <span>{counts.missing} missing</span>
                      <span aria-hidden="true">·</span>
                      <span>{updatedLabel}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <motion.button
                      type="button"
                      onClick={() => onOpenBrief(brief)}
                      whileHover={{ scale: 1.05 }}
                      whileTap={{ scale: 0.95 }}
                      className="inline-flex items-center gap-1 rounded-full border-2 border-espresso bg-cobalt px-4 py-2 text-xs font-bold text-cream hover:bg-cobalt-dark transition-colors cursor-pointer"
                    >
                      <span>Open</span>
                      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </motion.button>
                    <button
                      type="button"
                      onClick={() => startRename(brief)}
                      aria-label={`Rename ${brief.title}`}
                      className="rounded-full border-2 border-espresso bg-cream p-2 text-espresso hover:bg-cream-deep cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (editingId === brief.id) setEditingId(null);
                        onDeleteBrief(brief.id);
                      }}
                      aria-label={`Delete ${brief.title}`}
                      className="rounded-full border-2 border-espresso bg-cream p-2 text-poster-red hover:bg-poster-red hover:text-cream transition-colors cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              );
            })}
          </motion.ul>
        )}
      </div>
    </main>
  );
}
