import { useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { FIELD_LIMITS } from '../lib/briefSchema';
import type { DeliverableItem, DeliverableStatus } from '../types/brief';

interface DeliverablesTabProps {
  deliverables: DeliverableItem[];
  onUpdateDeliverable: (id: string, patch: Partial<DeliverableItem>) => void;
  onDeleteDeliverable: (id: string) => void;
  onAddDeliverable: (item: Omit<DeliverableItem, 'id'>) => void;
}

export function DeliverablesTab({
  deliverables,
  onUpdateDeliverable,
  onDeleteDeliverable,
  onAddDeliverable,
}: DeliverablesTabProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [newStatus, setNewStatus] = useState<DeliverableStatus>('to_confirm');

  const checkedCount = deliverables.filter((d) => d.checked).length;

  const commitEdit = (id: string) => {
    const clean = editLabel.trim();
    if (clean) {
      onUpdateDeliverable(id, { label: clean });
    }
    setEditingId(null);
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newLabel.trim();
    if (!clean) return;
    onAddDeliverable({ label: clean, status: newStatus, checked: false });
    setNewLabel('');
  };

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b-2 border-poster-red pb-3">
        <div>
          <h3 className="font-serif text-lg font-bold text-cobalt">Deliverables checklist</h3>
          <p className="mt-0.5 text-xs text-espresso-muted">
            Pages, features, and outputs to verify and tick off with the client.
          </p>
        </div>
        <span className="font-mono text-xs font-bold tabular-nums text-poster-red">
          {checkedCount} of {deliverables.length} checked
        </span>
      </div>

      {deliverables.length === 0 ? (
        <p className="py-8 text-sm italic text-espresso-faint">
          No deliverables yet. Add your first output below.
        </p>
      ) : (
        <ul className="divide-y-2 divide-dashed divide-poster-red/35 border-b-2 border-dashed border-poster-red/35">
          {deliverables.map((item) => {
            const isEditing = editingId === item.id;
            return (
              <motion.li
                key={item.id}
                layout
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                className="flex flex-wrap items-center justify-between gap-3 py-3.5"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <motion.button
                    type="button"
                    role="checkbox"
                    aria-checked={item.checked}
                    aria-label={`Mark ${item.label} as ${item.checked ? 'unchecked' : 'checked'}`}
                    onClick={() => onUpdateDeliverable(item.id, { checked: !item.checked })}
                    whileTap={{ scale: 0.85 }}
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 border-espresso transition-colors cursor-pointer ${
                      item.checked
                        ? 'bg-poster-red text-cream'
                        : 'bg-cream hover:bg-cream-deep'
                    }`}
                  >
                    {item.checked && <Check className="h-3.5 w-3.5 stroke-[3]" aria-hidden="true" />}
                  </motion.button>

                  {isEditing ? (
                    <div className="flex flex-1 items-center gap-2">
                      <input
                        type="text"
                        maxLength={FIELD_LIMITS.deliverableLabel}
                        value={editLabel}
                        onChange={(e) => setEditLabel(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitEdit(item.id);
                          if (e.key === 'Escape') setEditingId(null);
                        }}
                        aria-label="Edit deliverable label"
                        autoFocus
                        className="w-full rounded-lg border-2 border-cobalt bg-cream px-2.5 py-1 text-sm font-medium text-espresso focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => commitEdit(item.id)}
                        aria-label="Save deliverable"
                        className="rounded-full bg-cobalt p-1.5 text-cream cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        aria-label="Cancel editing deliverable"
                        className="rounded-full p-1 text-espresso-muted hover:text-espresso cursor-pointer"
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  ) : (
                    <span
                      className={`text-[15px] font-medium ${
                        item.checked ? 'text-espresso-faint line-through' : 'text-espresso'
                      }`}
                    >
                      {item.label}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateDeliverable(item.id, {
                        status: item.status === 'confirmed' ? 'to_confirm' : 'confirmed',
                      })
                    }
                    className={`rounded-full px-2.5 py-1 font-mono text-[11px] font-bold uppercase whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      item.status === 'confirmed'
                        ? 'bg-poster-red text-cream'
                        : 'bg-cobalt text-cream'
                    }`}
                  >
                    {item.status === 'confirmed' ? 'Confirmed' : 'To confirm'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(item.id);
                      setEditLabel(item.label);
                    }}
                    aria-label={`Edit ${item.label}`}
                    className="rounded-full p-1.5 text-espresso-muted hover:bg-cream-deep hover:text-espresso transition-colors cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (editingId === item.id) setEditingId(null);
                      onDeleteDeliverable(item.id);
                    }}
                    aria-label={`Delete ${item.label}`}
                    className="rounded-full p-1.5 text-espresso-muted hover:bg-poster-red hover:text-cream transition-colors cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </motion.li>
            );
          })}
        </ul>
      )}

      <form onSubmit={handleAdd} className="mt-5 flex flex-col gap-2.5 sm:flex-row">
        <input
          type="text"
          maxLength={FIELD_LIMITS.deliverableLabel}
          value={newLabel}
          onChange={(e) => setNewLabel(e.target.value)}
          placeholder="Add a deliverable item..."
          aria-label="New deliverable"
          className="flex-1 rounded-full border-2 border-espresso bg-cream px-4 py-2 text-sm text-espresso placeholder:text-espresso-faint focus:border-cobalt focus:outline-none"
        />
        <select
          value={newStatus}
          onChange={(e) => setNewStatus(e.target.value as DeliverableStatus)}
          aria-label="Deliverable confirmation status"
          className="rounded-full border-2 border-espresso bg-cream px-4 py-2 text-sm font-bold text-espresso focus:border-cobalt focus:outline-none"
        >
          <option value="to_confirm">To confirm</option>
          <option value="confirmed">Confirmed</option>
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
      </form>
    </div>
  );
}
