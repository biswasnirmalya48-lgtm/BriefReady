import { z } from 'zod';
import type {
  ClientQuestion,
  DeliverableItem,
  DeliverableStatus,
  ProjectBrief,
  QuestionPriority,
  RequirementItem,
  RequirementStatus,
} from '../types/brief';
import { FIELD_LIMITS, generateUniqueId, stripControlChars, verifyEvidenceQuote } from './briefSchema';

export const STORAGE_KEY = 'briefready.saved_briefs.v2';
const LEGACY_KEYS = ['briefready.saved_briefs.v1'];
export const MAX_STORAGE_BYTES = 2 * 1024 * 1024;
export const MAX_SAVED_BRIEFS = 50;

export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface StorageMutationResult {
  ok: boolean;
  briefs: ProjectBrief[];
  error?: string;
}

export interface RenameBriefResult extends StorageMutationResult {
  title: string | null;
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function safeIsoDate(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  const parsed = Date.parse(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return new Date(parsed).toISOString();
}

function cleanText(raw: unknown, maxLen: number, multiline = false): string {
  if (typeof raw !== 'string') return '';
  return stripControlChars(raw, multiline).trim().slice(0, maxLen);
}

const storedRequirementSchema = z
  .object({
    id: z.string().optional(),
    title: z.unknown(),
    status: z.unknown(),
    category: z.unknown().optional(),
    evidence: z.unknown().optional(),
    note: z.unknown().optional(),
    evidenceVerified: z.unknown().optional(),
  })
  .passthrough();

const storedDeliverableSchema = z
  .object({
    id: z.string().optional(),
    label: z.unknown(),
    status: z.unknown().optional(),
    checked: z.unknown().optional(),
  })
  .passthrough();

const storedQuestionSchema = z
  .object({
    id: z.string().optional(),
    question: z.unknown(),
    priority: z.unknown().optional(),
    reason: z.unknown().optional(),
    resolved: z.unknown().optional(),
  })
  .passthrough();

const storedBriefEnvelopeSchema = z
  .object({
    id: z.string(),
    title: z.string().nullable().optional(),
    summary: z.unknown().optional(),
    sourceText: z.unknown().optional(),
    requirements: z.unknown().optional(),
    deliverables: z.unknown().optional(),
    questions: z.unknown().optional(),
    createdAt: z.unknown().optional(),
    updatedAt: z.unknown().optional(),
  })
  .passthrough();

function parseStatus(raw: unknown): RequirementStatus {
  const normalized = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (normalized === 'confirmed' || normalized === 'unclear' || normalized === 'missing') {
    return normalized;
  }
  return 'unclear';
}

function parseDeliverableStatus(raw: unknown): DeliverableStatus {
  const normalized = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return normalized === 'confirmed' ? 'confirmed' : 'to_confirm';
}

function parsePriority(raw: unknown): QuestionPriority {
  const normalized = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (normalized === 'high' || normalized === 'medium' || normalized === 'low') {
    return normalized;
  }
  return 'medium';
}

function resolveUniqueId(rawId: unknown, prefix: string, seen: Set<string>): string {
  const cleaned = typeof rawId === 'string' ? cleanText(rawId, FIELD_LIMITS.id, false) : '';
  if (cleaned && !cleaned.startsWith('seed-') && !seen.has(cleaned)) {
    seen.add(cleaned);
    return cleaned;
  }
  return generateUniqueId(prefix, seen);
}

/**
 * Validates and normalizes any untrusted brief object (from localStorage or API responses).
 * Drops unknown keys, bounds all field lengths, strips control/bidi characters,
 * enforces valid enums/dates, guarantees unique IDs, and returns null if unusable.
 */
export function normalizeStoredBrief(
  raw: unknown,
  seenBriefIds?: Set<string>,
): ProjectBrief | null {
  const parsed = storedBriefEnvelopeSchema.safeParse(raw);
  if (!parsed.success) return null;

  const data = parsed.data;
  const rawId = cleanText(data.id, FIELD_LIMITS.id, false);
  if (!rawId || rawId.startsWith('seed-')) return null;

  const briefId = seenBriefIds && seenBriefIds.has(rawId)
    ? generateUniqueId('brief', seenBriefIds)
    : rawId;
  seenBriefIds?.add(briefId);

  const nowIso = new Date().toISOString();
  const createdAt = safeIsoDate(data.createdAt, nowIso);
  const updatedAt = safeIsoDate(data.updatedAt, createdAt);
  const title = cleanText(data.title, FIELD_LIMITS.briefTitle, false) || 'Untitled Brief';
  const summary = cleanText(data.summary, FIELD_LIMITS.briefSummary, true);
  const sourceText = cleanText(data.sourceText, FIELD_LIMITS.sourceText, true);

  const seenReqIds = new Set<string>();
  const rawReqs = Array.isArray(data.requirements) ? data.requirements : [];
  const requirements: RequirementItem[] = [];
  for (const item of rawReqs) {
    if (requirements.length >= FIELD_LIMITS.maxRequirements) break;
    const reqParsed = storedRequirementSchema.safeParse(item);
    if (!reqParsed.success) continue;
    const r = reqParsed.data;
    const rTitle = cleanText(r.title, FIELD_LIMITS.reqTitle, false);
    if (!rTitle) continue;

    const status = parseStatus(r.status);
    const category = cleanText(r.category, FIELD_LIMITS.reqCategory, false) || 'Scope';
    const note = cleanText(r.note, FIELD_LIMITS.reqNote, false);

    let evidence: string | null = null;
    let evidenceVerified = false;
    if (status !== 'missing') {
      const candidate = cleanText(r.evidence, FIELD_LIMITS.reqEvidence, false);
      if (candidate) {
        evidence = candidate;
        if (sourceText) {
          evidenceVerified = verifyEvidenceQuote(sourceText, candidate).verified;
        } else {
          evidenceVerified = false;
        }
      }
    }

    requirements.push({
      id: resolveUniqueId(r.id, 'req', seenReqIds),
      title: rTitle,
      status,
      category,
      evidence,
      note,
      evidenceVerified,
    });
  }

  const seenDelivIds = new Set<string>();
  const rawDelivs = Array.isArray(data.deliverables) ? data.deliverables : [];
  const deliverables: DeliverableItem[] = [];
  for (const item of rawDelivs) {
    if (deliverables.length >= FIELD_LIMITS.maxDeliverables) break;
    const dParsed = storedDeliverableSchema.safeParse(item);
    if (!dParsed.success) continue;
    const d = dParsed.data;
    const label = cleanText(d.label, FIELD_LIMITS.deliverableLabel, false);
    if (!label) continue;

    deliverables.push({
      id: resolveUniqueId(d.id, 'deliv', seenDelivIds),
      label,
      status: parseDeliverableStatus(d.status),
      checked: d.checked === true,
    });
  }

  const seenQIds = new Set<string>();
  const rawQs = Array.isArray(data.questions) ? data.questions : [];
  const questions: ClientQuestion[] = [];
  for (const item of rawQs) {
    if (questions.length >= FIELD_LIMITS.maxQuestions) break;
    const qParsed = storedQuestionSchema.safeParse(item);
    if (!qParsed.success) continue;
    const q = qParsed.data;
    const questionText = cleanText(q.question, FIELD_LIMITS.questionText, false);
    if (!questionText) continue;

    questions.push({
      id: resolveUniqueId(q.id, 'q', seenQIds),
      question: questionText,
      priority: parsePriority(q.priority),
      reason: cleanText(q.reason, FIELD_LIMITS.questionReason, false),
      resolved: q.resolved === true,
    });
  }

  return {
    id: briefId,
    title,
    summary,
    sourceText,
    requirements,
    deliverables,
    questions,
    createdAt,
    updatedAt,
  };
}

function getUtf8ByteLength(text: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text).length;
  }
  return text.length * 2;
}

function sortBriefsByUpdatedAt(briefs: ProjectBrief[]): ProjectBrief[] {
  return [...briefs].sort((a, b) => {
    const aTime = Date.parse(a.updatedAt);
    const bTime = Date.parse(b.updatedAt);
    return (Number.isFinite(bTime) ? bTime : 0) - (Number.isFinite(aTime) ? aTime : 0);
  });
}

function persistBriefs(
  briefs: ProjectBrief[],
  storage: StorageLike | null,
): StorageMutationResult {
  const bounded = sortBriefsByUpdatedAt(briefs).slice(0, MAX_SAVED_BRIEFS);
  if (!storage) {
    return {
      ok: false,
      briefs: bounded,
      error: 'Browser storage is unavailable. Changes are kept for this session only.',
    };
  }

  let serialized: string;
  try {
    serialized = JSON.stringify(bounded);
  } catch {
    return {
      ok: false,
      briefs: bounded,
      error: 'Could not serialize brief data for saving.',
    };
  }

  if (getUtf8ByteLength(serialized) > MAX_STORAGE_BYTES) {
    return {
      ok: false,
      briefs: bounded,
      error: 'Saved briefs exceed the local storage limit. Delete older briefs to save more.',
    };
  }

  try {
    storage.setItem(STORAGE_KEY, serialized);
    return { ok: true, briefs: bounded };
  } catch {
    return {
      ok: false,
      briefs: bounded,
      error: 'Browser storage is full or blocked. Changes were not persisted.',
    };
  }
}

/**
 * Loads ONLY real, validated user-saved briefs from localStorage.
 * Never seeds example or testing data, rejects oversized/corrupted payloads,
 * deduplicates IDs, and purges legacy seed records.
 */
export function loadSavedBriefs(storageOverride?: StorageLike | null): ProjectBrief[] {
  const storage = storageOverride === undefined ? getDefaultStorage() : storageOverride;
  if (!storage) return [];

  try {
    for (const oldKey of LEGACY_KEYS) {
      if (storage.getItem(oldKey) !== null) {
        storage.removeItem(oldKey);
      }
    }

    const raw = storage.getItem(STORAGE_KEY);
    if (!raw || raw.length === 0) return [];
    if (getUtf8ByteLength(raw) > MAX_STORAGE_BYTES) return [];

    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    const seenBriefIds = new Set<string>();
    const results: ProjectBrief[] = [];
    for (const entry of parsed) {
      if (results.length >= MAX_SAVED_BRIEFS) break;
      const normalized = normalizeStoredBrief(entry, seenBriefIds);
      if (normalized) {
        results.push(normalized);
      }
    }

    return sortBriefsByUpdatedAt(results);
  } catch {
    return [];
  }
}

export function saveBriefResult(
  brief: ProjectBrief,
  storageOverride?: StorageLike | null,
): StorageMutationResult {
  const storage = storageOverride === undefined ? getDefaultStorage() : storageOverride;
  const existing = loadSavedBriefs(storage);
  const nowIso = new Date().toISOString();
  const normalized = normalizeStoredBrief({
    ...brief,
    updatedAt: nowIso,
  });

  if (!normalized) {
    return {
      ok: false,
      briefs: existing,
      error: 'Brief data is invalid and could not be saved.',
    };
  }

  const next = [normalized, ...existing.filter((item) => item.id !== normalized.id)];
  return persistBriefs(next, storage);
}

export function saveBriefToStorage(
  brief: ProjectBrief,
  storageOverride?: StorageLike | null,
): ProjectBrief[] {
  return saveBriefResult(brief, storageOverride).briefs;
}

export function deleteBriefResult(
  id: string,
  storageOverride?: StorageLike | null,
): StorageMutationResult {
  const storage = storageOverride === undefined ? getDefaultStorage() : storageOverride;
  const next = loadSavedBriefs(storage).filter((item) => item.id !== id);
  return persistBriefs(next, storage);
}

export function deleteBriefFromStorage(
  id: string,
  storageOverride?: StorageLike | null,
): ProjectBrief[] {
  return deleteBriefResult(id, storageOverride).briefs;
}

export function renameBriefResult(
  id: string,
  newTitle: string,
  storageOverride?: StorageLike | null,
): RenameBriefResult {
  const storage = storageOverride === undefined ? getDefaultStorage() : storageOverride;
  const existing = loadSavedBriefs(storage);
  const cleanTitle = cleanText(newTitle, FIELD_LIMITS.briefTitle, false);
  if (!cleanTitle) {
    return {
      ok: false,
      briefs: existing,
      title: null,
      error: 'Brief title cannot be empty.',
    };
  }

  const nowIso = new Date().toISOString();
  const found = existing.some((item) => item.id === id);
  if (!found) {
    return {
      ok: false,
      briefs: existing,
      title: null,
      error: 'Saved brief was not found.',
    };
  }

  const next = existing.map((item) =>
    item.id === id ? { ...item, title: cleanTitle, updatedAt: nowIso } : item,
  );
  const persisted = persistBriefs(next, storage);
  return { ...persisted, title: persisted.ok ? cleanTitle : null };
}

export function renameBriefInStorage(
  id: string,
  newTitle: string,
  storageOverride?: StorageLike | null,
): ProjectBrief[] {
  return renameBriefResult(id, newTitle, storageOverride).briefs;
}
