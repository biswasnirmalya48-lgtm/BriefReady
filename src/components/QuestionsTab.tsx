import { useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Copy, Pencil, Plus, Trash2, X } from 'lucide-react';
import { FIELD_LIMITS, sortQuestionsByPriority } from '../lib/briefSchema';
import type { ClientQuestion, QuestionPriority } from '../types/brief';

interface QuestionsTabProps {
  questions: ClientQuestion[];
  onCopyQuestions: () => void;
  onUpdateQuestion: (id: string, patch: Partial<ClientQuestion>) => void;
  onDeleteQuestion: (id: string) => void;
  onAddQuestion: (item: Omit<ClientQuestion, 'id'>) => void;
}

export function QuestionsTab({
  questions,
  onCopyQuestions,
  onUpdateQuestion,
  onDeleteQuestion,
  onAddQuestion,
}: QuestionsTabProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [editPriority, setEditPriority] = useState<QuestionPriority>('high');

  const [newQuestion, setNewQuestion] = useState('');
  const [newPriority, setNewPriority] = useState<QuestionPriority>('high');
  const [newReason, setNewReason] = useState('');

  const ordered = sortQuestionsByPriority(questions);
  const openCount = questions.filter((q) => !q.resolved).length;

  const commitEdit = (id: string) => {
    const clean = editText.trim();
    if (clean) {
      onUpdateQuestion(id, { question: clean, priority: editPriority });
    }
    setEditingId(null);
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newQuestion.trim();
    if (!clean) return;
    onAddQuestion({
      question: clean,
      priority: newPriority,
      reason: newReason.trim(),
      resolved: false,
    });
    setNewQuestion('');
    setNewReason('');
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-cobalt pb-3">
        <div>
          <h3 className="font-serif text-lg font-bold text-cobalt">
            Client questions{' '}
            <span className="font-mono text-xs font-bold tabular-nums text-poster-red">
              ({openCount} open)
            </span>
          </h3>
          <p className="mt-0.5 text-xs text-espresso-muted">
            Most important unknowns come first, ready to copy and send.
          </p>
        </div>

        <motion.button
          type="button"
          onClick={onCopyQuestions}
          whileHover={{ scale: 1.04 }}
          whileTap={{ scale: 0.95 }}
          className="inline-flex items-center gap-1.5 rounded-full border-2 border-espresso bg-cream px-4 py-1.5 text-xs font-bold text-espresso hover:bg-cobalt hover:text-cream transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
          Copy questions
        </motion.button>
      </div>

      {ordered.length === 0 ? (
        <p className="py-8 text-sm italic text-espresso-faint">
          No client questions yet. Add one below.
        </p>
      ) : (
        <ol className="divide-y-2 divide-dashed divide-poster-red/35 border-b-2 border-dashed border-poster-red/35">
          {ordered.map((q, idx) => {
            const isEditing = editingId === q.id;
            const priorityClass = q.resolved
              ? 'bg-cream-deep text-espresso-faint'
              : q.priority === 'high'
                ? 'bg-poster-red text-cream'
                : q.priority === 'medium'
                  ? 'bg-cobalt text-cream'
                  : 'bg-espresso text-cream';

            return (
              <motion.li
                key={q.id}
                layout
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                className="flex items-start justify-between gap-3 py-4"
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <motion.button
                    type="button"
                    role="checkbox"
                    aria-checked={q.resolved}
                    aria-label={`Mark question ${idx + 1} as ${q.resolved ? 'open' : 'answered'}`}
                    onClick={() => onUpdateQuestion(q.id, { resolved: !q.resolved })}
                    whileTap={{ scale: 0.85 }}
                    className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 border-espresso transition-colors cursor-pointer ${
                      q.resolved
                        ? 'bg-cobalt text-cream'
                        : 'bg-cream hover:bg-cream-deep'
                    }`}
                  >
                    {q.resolved && <Check className="h-3.5 w-3.5 stroke-[3]" aria-hidden="true" />}
                  </motion.button>

                  {isEditing ? (
                    <div className="flex-1 space-y-2">
                      <textarea
                        rows={2}
                        maxLength={FIELD_LIMITS.questionText}
                        value={editText}
                        onChange={(e) => setEditText(e.target.value)}
                        aria-label="Edit client question"
                        className="w-full rounded-lg border-2 border-cobalt bg-cream px-2.5 py-1.5 text-sm text-espresso focus:outline-none"
                      />
                      <div className="flex items-center justify-between gap-2">
                        <select
                          value={editPriority}
                          onChange={(e) => setEditPriority(e.target.value as QuestionPriority)}
                          aria-label="Edit question priority"
                          className="rounded-full border-2 border-espresso bg-cream px-3 py-1 text-xs font-bold text-espresso focus:border-cobalt focus:outline-none"
                        >
                          <option value="high">High priority</option>
                          <option value="medium">Medium priority</option>
                          <option value="low">Low priority</option>
                        </select>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            aria-label="Cancel question edit"
                            className="p-1 text-espresso-muted hover:text-espresso cursor-pointer"
                          >
                            <X className="h-4 w-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => commitEdit(q.id)}
                            className="rounded-full border-2 border-espresso bg-cobalt px-3.5 py-1 text-xs font-bold text-cream cursor-pointer"
                          >
                            Save
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-[15px] leading-snug ${
                          q.resolved ? 'text-espresso-faint line-through' : 'font-semibold text-espresso'
                        }`}
                      >
                        <span className="mr-2 font-poster text-base text-poster-red">
                          {idx + 1}.
                        </span>
                        {q.question}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider ${priorityClass}`}
                        >
                          {q.resolved ? 'Answered' : `${q.priority} priority`}
                        </span>
                        {q.reason && (
                          <span className="text-espresso-muted">{q.reason}</span>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {!isEditing && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(q.id);
                        setEditText(q.question);
                        setEditPriority(q.priority);
                      }}
                      aria-label={`Edit question ${idx + 1}`}
                      className="rounded-full p-1.5 text-espresso-muted hover:bg-cream-deep hover:text-espresso transition-colors cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (editingId === q.id) setEditingId(null);
                        onDeleteQuestion(q.id);
                      }}
                      aria-label={`Delete question ${idx + 1}`}
                      className="rounded-full p-1.5 text-espresso-muted hover:bg-poster-red hover:text-cream transition-colors cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </motion.li>
            );
          })}
        </ol>
      )}

      <form onSubmit={handleAdd} className="mt-5 space-y-2.5">
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <input
            type="text"
            maxLength={FIELD_LIMITS.questionText}
            value={newQuestion}
            onChange={(e) => setNewQuestion(e.target.value)}
            placeholder="Add a clarification question for the client..."
            aria-label="New client question"
            className="flex-1 rounded-full border-2 border-espresso bg-cream px-4 py-2 text-sm text-espresso placeholder:text-espresso-faint focus:border-cobalt focus:outline-none"
          />
          <select
            value={newPriority}
            onChange={(e) => setNewPriority(e.target.value as QuestionPriority)}
            aria-label="New question priority"
            className="rounded-full border-2 border-espresso bg-cream px-4 py-2 text-sm font-bold text-espresso focus:border-cobalt focus:outline-none"
          >
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
          <motion.button
            type="submit"
            whileHover={{ scale: 1.04 }}
            whileTap={{ scale: 0.95 }}
            className="inline-flex items-center justify-center gap-1.5 rounded-full border-2 border-espresso bg-cobalt px-5 py-2 text-sm font-bold text-cream poster-card-shadow hover:bg-cobalt-dark transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add
          </motion.button>
        </div>
        <input
          type="text"
          maxLength={FIELD_LIMITS.questionReason}
          value={newReason}
          onChange={(e) => setNewReason(e.target.value)}
          placeholder="Optional note on which gap this question resolves"
          aria-label="Reason for question"
          className="w-full rounded-full border border-espresso/40 bg-cream px-4 py-1.5 text-xs text-espresso placeholder:text-espresso-faint focus:border-cobalt focus:outline-none"
        />
      </form>
    </div>
  );
}
