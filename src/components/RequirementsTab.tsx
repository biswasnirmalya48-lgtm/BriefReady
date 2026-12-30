import { useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { FIELD_LIMITS, countByStatus, filterRequirements, verifyEvidenceQuote } from '../lib/briefSchema';
import type { RequirementItem, RequirementStatus } from '../types/brief';

interface RequirementsTabProps {
  requirements: RequirementItem[];
  sourceText: string;
  activeReqId: string | null;
  onSelectReq: (id: string | null) => void;
  onUpdateReq: (id: string, patch: Partial<RequirementItem>) => void;
  onDeleteReq: (id: string) => void;
  onAddReq: (item: Omit<RequirementItem, 'id'>) => void;
}

const SECTION_META: {
  status: RequirementStatus;
  label: string;
  badgeClass: string;
  ruleColor: string;
  hint: string;
}[] = [
  {
    status: 'confirmed',
    label: 'Confirmed',
    badgeClass: 'bg-poster-red text-cream',
    ruleColor: 'border-poster-red',
    hint: 'Explicitly stated in the request',
  },
  {
    status: 'unclear',
    label: 'Unclear',
    badgeClass: 'bg-cobalt text-cream',
    ruleColor: 'border-cobalt',
    hint: 'Vague wording — confirm before quoting',
  },
  {
    status: 'missing',
    label: 'Missing',
    badgeClass: 'bg-espresso text-cream',
    ruleColor: 'border-espresso/40',
    hint: 'Not mentioned anywhere in the request',
  },
];

export function RequirementsTab({
  requirements,
  sourceText,
  activeReqId,
  onSelectReq,
  onUpdateReq,
  onDeleteReq,
  onAddReq,
}: RequirementsTabProps) {
  const [filter, setFilter] = useState<'all' | RequirementStatus>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editEvidence, setEditEvidence] = useState('');
  const [editStatus, setEditStatus] = useState<RequirementStatus>('confirmed');

  const [isAdding, setIsAdding] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState('Scope');
  const [newStatus, setNewStatus] = useState<RequirementStatus>('missing');
  const [newNote, setNewNote] = useState('');
  const [newEvidence, setNewEvidence] = useState('');

  const counts = countByStatus(requirements);
  const filtered = filterRequirements(requirements, filter);

  const startEdit = (item: RequirementItem) => {
    setEditingId(item.id);
    setEditTitle(item.title);
    setEditCategory(item.category);
    setEditNote(item.note);
    setEditEvidence(item.evidence ?? '');
    setEditStatus(item.status);
  };

  const commitEdit = (id: string) => {
    const cleanTitle = editTitle.trim();
    if (!cleanTitle) return;
    let nextEvidence: string | null = null;
    let nextVerified = false;
    if (editStatus !== 'missing' && editEvidence.trim()) {
      const match = verifyEvidenceQuote(sourceText, editEvidence.trim());
      nextEvidence = match.verified ? match.matchedText : editEvidence.trim();
      nextVerified = match.verified;
    }
    onUpdateReq(id, {
      title: cleanTitle,
      category: editCategory.trim() || 'Scope',
      status: editStatus,
      note: editNote.trim(),
      evidence: nextEvidence,
      evidenceVerified: nextVerified,
    });
    setEditingId(null);
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = newTitle.trim();
    if (!cleanTitle) return;
    let evidence: string | null = null;
    let evidenceVerified = false;
    if (newStatus !== 'missing' && newEvidence.trim()) {
      const match = verifyEvidenceQuote(sourceText, newEvidence.trim());
      evidence = match.verified ? match.matchedText : newEvidence.trim();
      evidenceVerified = match.verified;
    }
    onAddReq({
      title: cleanTitle,
      category: newCategory.trim() || 'Scope',
      status: newStatus,
      note: newNote.trim(),
      evidence,
      evidenceVerified,
    });
    setNewTitle('');
    setNewNote('');
    setNewEvidence('');
    setIsAdding(false);
  };

  const sectionsToShow = SECTION_META.filter((sec) =>
    filter === 'all' ? true : sec.status === filter,
  );

  return (
    <div>
      {/* Filter pill bar + Add button */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-5">
        <div
          role="group"
          aria-label="Filter requirements by status"
          className="flex flex-wrap items-center gap-1 rounded-full border-2 border-espresso bg-cream p-1 max-w-full"
        >
          {(
            [
              { id: 'all', label: `All (${requirements.length})` },
              { id: 'confirmed', label: `Confirmed (${counts.confirmed})` },
              { id: 'unclear', label: `Unclear (${counts.unclear})` },
              { id: 'missing', label: `Missing (${counts.missing})` },
            ] as const
          ).map((opt) => {
            const active = filter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                aria-pressed={active}
                className={`relative rounded-full px-2.5 py-1.5 text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors tabular-nums sm:px-3 sm:text-xs ${
                  active ? 'text-cream' : 'text-espresso hover:text-cobalt'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="req-filter-pill"
                    transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                    className={`absolute inset-0 rounded-full ${
                      opt.id === 'confirmed'
                        ? 'bg-poster-red'
                        : opt.id === 'unclear'
                          ? 'bg-cobalt'
                          : 'bg-espresso'
                    }`}
                  />
                )}
                <span className="relative z-10">{opt.label}</span>
              </button>
            );
          })}
        </div>

        {!isAdding && (
          <motion.button
            type="button"
            onClick={() => setIsAdding(true)}
            whileHover={{ scale: 1.04 }}
            whileTap={{ scale: 0.95 }}
            className="inline-flex items-center gap-1.5 rounded-full border-2 border-espresso bg-cream px-3.5 py-1.5 text-xs font-bold text-espresso hover:bg-cobalt hover:text-cream transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add item
          </motion.button>
        )}
      </div>

      {/* Inline Add Form */}
      {isAdding && (
        <motion.form
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          onSubmit={handleAdd}
          className="mb-6 rounded-xl border-2 border-espresso bg-cream p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-serif text-sm font-bold text-cobalt">New requirement or gap</h3>
            <button
              type="button"
              onClick={() => setIsAdding(false)}
              aria-label="Cancel adding item"
              className="rounded-full p-1 text-espresso-muted hover:text-espresso cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <input
              type="text"
              required
              maxLength={FIELD_LIMITS.reqTitle}
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Requirement title"
              aria-label="Requirement title"
              className="rounded-lg border-2 border-espresso bg-cream-card px-3 py-1.5 text-sm font-medium text-espresso placeholder:text-espresso-faint sm:col-span-2 focus:border-cobalt focus:outline-none"
            />
            <select
              value={newStatus}
              onChange={(e) => setNewStatus(e.target.value as RequirementStatus)}
              aria-label="Requirement classification"
              className="rounded-lg border-2 border-espresso bg-cream-card px-3 py-1.5 text-sm font-bold text-espresso focus:border-cobalt focus:outline-none"
            >
              <option value="confirmed">Confirmed</option>
              <option value="unclear">Unclear</option>
              <option value="missing">Missing</option>
            </select>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              type="text"
              maxLength={FIELD_LIMITS.reqCategory}
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              placeholder="Category (e.g. Scope)"
              aria-label="Requirement category"
              className="rounded-lg border-2 border-espresso bg-cream-card px-3 py-1.5 text-sm text-espresso placeholder:text-espresso-faint focus:border-cobalt focus:outline-none"
            />
            {newStatus !== 'missing' && (
              <input
                type="text"
                maxLength={FIELD_LIMITS.reqEvidence}
                value={newEvidence}
                onChange={(e) => setNewEvidence(e.target.value)}
                placeholder="Exact quote from request text"
                aria-label="Evidence quote"
                className="rounded-lg border-2 border-espresso bg-cream-card px-3 py-1.5 text-sm text-espresso placeholder:text-espresso-faint focus:border-cobalt focus:outline-none"
              />
            )}
          </div>
          <input
            type="text"
            maxLength={FIELD_LIMITS.reqNote}
            value={newNote}
            onChange={(e) => setNewNote(e.target.value)}
            placeholder="Short explanation of why this matters"
            aria-label="Requirement note"
            className="w-full rounded-lg border-2 border-espresso bg-cream-card px-3 py-1.5 text-sm text-espresso placeholder:text-espresso-faint focus:border-cobalt focus:outline-none"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsAdding(false)}
              className="rounded-full px-3.5 py-1.5 text-xs font-bold text-espresso-muted hover:text-espresso cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-full border-2 border-espresso bg-cobalt px-4 py-1.5 text-xs font-bold text-cream hover:bg-cobalt-dark transition-colors cursor-pointer"
            >
              Save item
            </button>
          </div>
        </motion.form>
      )}

      {/* Requirement Groups */}
      <div className="space-y-8">
        {sectionsToShow.map((sec) => {
          const items = filtered.filter((r) => r.status === sec.status);
          return (
            <section key={sec.status} aria-label={sec.label}>
              <div className={`flex flex-wrap items-center justify-between gap-2 border-b-2 pb-2 ${sec.ruleColor}`}>
                <div className="flex items-center gap-2.5">
                  <span
                    className={`rounded-full px-3 py-0.5 font-mono text-[11px] font-bold uppercase tracking-wider ${sec.badgeClass}`}
                  >
                    {sec.label}
                  </span>
                  <span className="font-mono text-xs font-bold tabular-nums text-espresso-faint">
                    {items.length}
                  </span>
                </div>
                <span className="hidden text-xs font-medium text-espresso-faint sm:inline">
                  {sec.hint}
                </span>
              </div>

              {items.length === 0 ? (
                <p className="py-4 text-sm italic text-espresso-faint">
                  No items in {sec.label.toLowerCase()} yet.
                </p>
              ) : (
                <ul className="divide-y-2 divide-dashed divide-poster-red/30">
                  {items.map((item) => {
                    const isSelected = activeReqId === item.id;
                    const isEditing = editingId === item.id;

                    if (isEditing) {
                      return (
                        <li key={item.id} className="my-2 space-y-2.5 rounded-xl border-2 border-espresso bg-cream p-3.5">
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                            <input
                              type="text"
                              maxLength={FIELD_LIMITS.reqTitle}
                              value={editTitle}
                              onChange={(e) => setEditTitle(e.target.value)}
                              aria-label="Edit requirement title"
                              className="rounded-lg border-2 border-cobalt bg-cream-card px-2.5 py-1.5 text-sm font-bold text-espresso sm:col-span-2 focus:outline-none"
                            />
                            <select
                              value={editStatus}
                              onChange={(e) => setEditStatus(e.target.value as RequirementStatus)}
                              aria-label="Edit classification"
                              className="rounded-lg border-2 border-espresso bg-cream-card px-2.5 py-1.5 text-sm font-bold text-espresso focus:border-cobalt focus:outline-none"
                            >
                              <option value="confirmed">Confirmed</option>
                              <option value="unclear">Unclear</option>
                              <option value="missing">Missing</option>
                            </select>
                          </div>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <input
                              type="text"
                              maxLength={FIELD_LIMITS.reqCategory}
                              value={editCategory}
                              onChange={(e) => setEditCategory(e.target.value)}
                              aria-label="Edit category"
                              placeholder="Category"
                              className="rounded-lg border-2 border-espresso bg-cream-card px-2.5 py-1.5 text-xs text-espresso focus:border-cobalt focus:outline-none"
                            />
                            {editStatus !== 'missing' && (
                              <input
                                type="text"
                                maxLength={FIELD_LIMITS.reqEvidence}
                                value={editEvidence}
                                onChange={(e) => setEditEvidence(e.target.value)}
                                aria-label="Edit evidence quote"
                                placeholder="Exact quote from request"
                                className="rounded-lg border-2 border-espresso bg-cream-card px-2.5 py-1.5 text-xs text-espresso focus:border-cobalt focus:outline-none"
                              />
                            )}
                          </div>
                          <input
                            type="text"
                            maxLength={FIELD_LIMITS.reqNote}
                            value={editNote}
                            onChange={(e) => setEditNote(e.target.value)}
                            aria-label="Edit note"
                            placeholder="Short explanation"
                            className="w-full rounded-lg border-2 border-espresso bg-cream-card px-2.5 py-1.5 text-xs text-espresso focus:border-cobalt focus:outline-none"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="rounded-full px-3 py-1 text-xs font-bold text-espresso-muted hover:text-espresso cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => commitEdit(item.id)}
                              className="inline-flex items-center gap-1 rounded-full border-2 border-espresso bg-cobalt px-3.5 py-1 text-xs font-bold text-cream hover:bg-cobalt-dark cursor-pointer"
                            >
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              Save
                            </button>
                          </div>
                        </li>
                      );
                    }

                    return (
                      <motion.li
                        key={item.id}
                        layout
                        initial={{ opacity: 0, x: -8 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ type: 'spring', stiffness: 320, damping: 28 }}
                        className={`rounded-lg py-3.5 px-2.5 -mx-2.5 transition-colors ${
                          isSelected ? 'bg-cream-deep/90' : 'hover:bg-cream/80'
                        }`}
                        onMouseEnter={() => {
                          if (item.evidence) onSelectReq(item.id);
                        }}
                        onFocus={() => {
                          if (item.evidence) onSelectReq(item.id);
                        }}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                              {item.evidence ? (
                                <button
                                  type="button"
                                  onClick={() => onSelectReq(isSelected ? null : item.id)}
                                  className="text-left font-serif text-base font-bold text-cobalt hover:text-poster-red transition-colors cursor-pointer"
                                >
                                  {item.title}
                                </button>
                              ) : (
                                <span className="font-serif text-base font-bold text-espresso">
                                  {item.title}
                                </span>
                              )}
                              <span className="font-mono text-[11px] font-semibold uppercase tracking-wide text-espresso-faint">
                                · {item.category}
                              </span>
                            </div>

                            {item.note && (
                              <p className="mt-1 text-sm leading-snug text-espresso-muted">
                                {item.note}
                              </p>
                            )}

                            {item.evidence && (
                              <button
                                type="button"
                                onClick={() => onSelectReq(isSelected ? null : item.id)}
                                className="mt-2 inline-flex flex-wrap items-center gap-x-2 text-left text-xs cursor-pointer"
                              >
                                <span className="font-medium italic text-espresso">
                                  “{item.evidence}”
                                </span>
                                <span
                                  className={`font-mono font-bold ${
                                    item.evidenceVerified ? 'text-cobalt' : 'text-poster-red'
                                  }`}
                                >
                                  {item.evidenceVerified
                                    ? '· verified'
                                    : '· quote not matched verbatim'}
                                </span>
                              </button>
                            )}
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <select
                              value={item.status}
                              onChange={(e) => {
                                const nextStatus = e.target.value as RequirementStatus;
                                onUpdateReq(item.id, {
                                  status: nextStatus,
                                  evidence: nextStatus === 'missing' ? null : item.evidence,
                                  evidenceVerified:
                                    nextStatus === 'missing' ? false : item.evidenceVerified,
                                });
                              }}
                              aria-label={`Change classification for ${item.title}`}
                              className="rounded-full border border-espresso/30 bg-cream px-2 py-1 text-xs font-bold text-espresso hover:border-espresso focus:border-cobalt focus:outline-none cursor-pointer"
                            >
                              <option value="confirmed">Confirmed</option>
                              <option value="unclear">Unclear</option>
                              <option value="missing">Missing</option>
                            </select>
                            <button
                              type="button"
                              onClick={() => startEdit(item)}
                              aria-label={`Edit ${item.title}`}
                              className="rounded-full p-1.5 text-espresso-muted hover:bg-cream-deep hover:text-espresso transition-colors cursor-pointer"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (editingId === item.id) setEditingId(null);
                                onDeleteReq(item.id);
                              }}
                              aria-label={`Delete ${item.title}`}
                              className="rounded-full p-1.5 text-espresso-muted hover:bg-poster-red hover:text-cream transition-colors cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      </motion.li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
