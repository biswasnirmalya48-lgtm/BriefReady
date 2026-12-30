import type {
  ClientQuestion,
  DeliverableItem,
  DeliverableStatus,
  ProjectBrief,
  QuestionPriority,
  RequirementItem,
  RequirementStatus,
} from '../types/brief';

const VALID_REQ_STATUSES: RequirementStatus[] = ['confirmed', 'unclear', 'missing'];
const VALID_DELIV_STATUSES: DeliverableStatus[] = ['confirmed', 'to_confirm'];
const VALID_PRIORITIES: QuestionPriority[] = ['high', 'medium', 'low'];

const PRIORITY_RANK: Record<QuestionPriority, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

export const BRIEF_RESPONSE_JSON_SCHEMA = {
  type: 'object',
  properties: {
    title: {
      type: 'string',
      description: 'Short, concrete project title (3 to 7 words).',
    },
    summary: {
      type: 'string',
      description: 'Plain 1 to 2 sentence summary strictly reflecting what the request says without inventing scope.',
    },
    requirements: {
      type: 'array',
      description: 'Every extracted or conspicuously missing requirement from the project request.',
      items: {
        type: 'object',
        properties: {
          title: {
            type: 'string',
            description: 'Concise requirement or gap name (e.g., "Spring launch window", "Deadline", "Page list").',
          },
          status: {
            type: 'string',
            enum: ['confirmed', 'unclear', 'missing'],
            description: 'confirmed if explicitly stated, unclear if vague/ambiguous, missing if not mentioned at all.',
          },
          category: {
            type: 'string',
            description: 'Short category like Scope, Timeline, Budget, Design, Content, Technical, or Ownership.',
          },
          evidence: {
            type: 'string',
            description: 'Exact verbatim substring copied from the source request for confirmed or unclear items. Use an empty string "" for missing items.',
          },
          note: {
            type: 'string',
            description: 'Short 1-sentence explanation of why this is confirmed, ambiguous, or needed before quoting.',
          },
        },
        required: ['title', 'status', 'category', 'evidence', 'note'],
      },
    },
    deliverables: {
      type: 'array',
      description: 'Actionable checklist of pages, features, or outputs mentioned or directly implied for confirmation.',
      items: {
        type: 'object',
        properties: {
          label: {
            type: 'string',
            description: 'Short deliverable item (e.g., "Homepage", "Contact form", "Hosting setup").',
          },
          status: {
            type: 'string',
            enum: ['confirmed', 'to_confirm'],
            description: 'confirmed if explicitly requested, to_confirm if implied or needing client sign-off.',
          },
        },
        required: ['label', 'status'],
      },
    },
    questions: {
      type: 'array',
      description: 'Prioritised clarification questions ready to send to the client to resolve unclear and missing items.',
      items: {
        type: 'object',
        properties: {
          question: {
            type: 'string',
            description: 'Clear, direct, polite question a freelancer can send directly to the client.',
          },
          priority: {
            type: 'string',
            enum: ['high', 'medium', 'low'],
            description: 'high for blockers (deadline, scope, budget), medium for design/content, low for nice-to-haves.',
          },
          reason: {
            type: 'string',
            description: 'Brief note tying this question back to the unclear or missing item it resolves.',
          },
        },
        required: ['question', 'priority', 'reason'],
      },
    },
  },
  required: ['title', 'summary', 'requirements', 'deliverables', 'questions'],
};

function makeId(prefix: string, index: number): string {
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}-${Date.now().toString(36)}-${index}-${rand}`;
}

export interface EvidenceMatch {
  verified: boolean;
  start: number;
  end: number;
  matchedText: string;
}

/**
 * Collapses runs of whitespace to single spaces while recording the original
 * start and end character offsets for each normalized character.
 */
function normalizeWithOffsets(input: string): {
  text: string;
  starts: number[];
  ends: number[];
} {
  let text = '';
  const starts: number[] = [];
  const ends: number[] = [];
  let inWhitespace = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const isWs = ch.trim() === '';
    if (isWs) {
      if (text.length > 0 && !inWhitespace) {
        text += ' ';
        starts.push(i);
        ends.push(i + 1);
      } else if (inWhitespace && ends.length > 0) {
        ends[ends.length - 1] = i + 1;
      }
      inWhitespace = true;
    } else {
      text += ch.toLowerCase();
      starts.push(i);
      ends.push(i + 1);
      inWhitespace = false;
    }
  }

  if (text.endsWith(' ')) {
    text = text.slice(0, -1);
    starts.pop();
    ends.pop();
  }

  return { text, starts, ends };
}

/**
 * Verifies whether an evidence quote actually appears in the pasted source text.
 * Matches directly first (case-insensitive), then falls back to linear-time
 * whitespace-flexible matching so line breaks or double spaces don't cause false
 * negatives without constructing dynamic regular expressions.
 */
export function verifyEvidenceQuote(sourceText: string, evidence: string | null): EvidenceMatch {
  if (!evidence || !evidence.trim() || !sourceText.trim()) {
    return { verified: false, start: -1, end: -1, matchedText: '' };
  }

  const cleanEvidence = evidence.trim().replace(/^[“"']+|[”"']+$/g, '').trim();
  if (!cleanEvidence) {
    return { verified: false, start: -1, end: -1, matchedText: '' };
  }

  const directIdx = sourceText.toLowerCase().indexOf(cleanEvidence.toLowerCase());
  if (directIdx !== -1) {
    return {
      verified: true,
      start: directIdx,
      end: directIdx + cleanEvidence.length,
      matchedText: sourceText.slice(directIdx, directIdx + cleanEvidence.length),
    };
  }

  const normSource = normalizeWithOffsets(sourceText);
  const normEvidence = normalizeWithOffsets(cleanEvidence).text;
  if (!normEvidence) {
    return { verified: false, start: -1, end: -1, matchedText: '' };
  }

  const normIdx = normSource.text.indexOf(normEvidence);
  if (normIdx !== -1) {
    const start = normSource.starts[normIdx];
    const end = normSource.ends[normIdx + normEvidence.length - 1];
    return {
      verified: true,
      start,
      end,
      matchedText: sourceText.slice(start, end),
    };
  }

  return { verified: false, start: -1, end: -1, matchedText: '' };
}

export interface SourceSegment {
  text: string;
  highlighted: boolean;
}

export function splitSourceForHighlight(sourceText: string, evidence: string | null): SourceSegment[] {
  const match = verifyEvidenceQuote(sourceText, evidence);
  if (!match.verified || match.start < 0 || match.end <= match.start) {
    return [{ text: sourceText, highlighted: false }];
  }

  const segments: SourceSegment[] = [];
  if (match.start > 0) {
    segments.push({ text: sourceText.slice(0, match.start), highlighted: false });
  }
  segments.push({ text: sourceText.slice(match.start, match.end), highlighted: true });
  if (match.end < sourceText.length) {
    segments.push({ text: sourceText.slice(match.end), highlighted: false });
  }
  return segments;
}

export type ValidationResult =
  | { ok: true; brief: ProjectBrief }
  | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const MAX_REQUIREMENTS = 80;
const MAX_DELIVERABLES = 80;
const MAX_QUESTIONS = 60;

function asTrimmedString(value: unknown, fallback = '', maxLen = 1000): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  return trimmed.length > maxLen ? trimmed.slice(0, maxLen) : trimmed;
}

export function validateAndNormalizeBrief(raw: unknown, sourceText: string): ValidationResult {
  if (!isRecord(raw)) {
    return { ok: false, error: 'AI response was not a structured JSON object.' };
  }

  const trimmedSource = sourceText.trim();
  if (!trimmedSource) {
    return { ok: false, error: 'Source request text cannot be empty.' };
  }

  const title = asTrimmedString(raw.title, 'Untitled Project Brief', 160);
  const summary = asTrimmedString(
    raw.summary,
    'Structured brief extracted from the pasted request.',
    1000,
  );

  if (!Array.isArray(raw.requirements)) {
    return { ok: false, error: 'AI response is missing the requirements list.' };
  }

  const requirements: RequirementItem[] = [];
  const reqLimit = Math.min(raw.requirements.length, MAX_REQUIREMENTS);
  for (let i = 0; i < reqLimit; i++) {
    const entry = raw.requirements[i];
    if (!isRecord(entry)) continue;

    const reqTitle = asTrimmedString(entry.title, '', 200);
    if (!reqTitle) continue;

    const statusRaw = asTrimmedString(entry.status, '', 32).toLowerCase() as RequirementStatus;
    const status: RequirementStatus = VALID_REQ_STATUSES.includes(statusRaw)
      ? statusRaw
      : 'unclear';

    const category = asTrimmedString(entry.category, 'Scope', 64);
    const note = asTrimmedString(entry.note, '', 600);

    // Enforce "No invented requirements": missing items never carry fabricated evidence quotes
    let evidence: string | null = null;
    let evidenceVerified = false;
    if (status !== 'missing') {
      const candidate = asTrimmedString(entry.evidence, '', 1000);
      if (candidate) {
        const match = verifyEvidenceQuote(trimmedSource, candidate);
        evidence = match.verified ? match.matchedText : candidate;
        evidenceVerified = match.verified;
      }
    }

    requirements.push({
      id: makeId('req', i),
      title: reqTitle,
      status,
      category,
      evidence,
      note,
      evidenceVerified,
    });
  }

  if (requirements.length === 0) {
    return { ok: false, error: 'No valid requirements could be extracted from the response.' };
  }

  const deliverables: DeliverableItem[] = [];
  if (Array.isArray(raw.deliverables)) {
    const delivLimit = Math.min(raw.deliverables.length, MAX_DELIVERABLES);
    for (let i = 0; i < delivLimit; i++) {
      const entry = raw.deliverables[i];
      if (!isRecord(entry)) continue;
      const label = asTrimmedString(entry.label, '', 240);
      if (!label) continue;
      const statusRaw = asTrimmedString(entry.status, '', 32).toLowerCase() as DeliverableStatus;
      const status: DeliverableStatus = VALID_DELIV_STATUSES.includes(statusRaw)
        ? statusRaw
        : 'to_confirm';
      deliverables.push({
        id: makeId('deliv', i),
        label,
        status,
        checked: false,
      });
    }
  }

  const questions: ClientQuestion[] = [];
  if (Array.isArray(raw.questions)) {
    const qLimit = Math.min(raw.questions.length, MAX_QUESTIONS);
    for (let i = 0; i < qLimit; i++) {
      const entry = raw.questions[i];
      if (!isRecord(entry)) continue;
      const questionText = asTrimmedString(entry.question, '', 500);
      if (!questionText) continue;
      const priorityRaw = asTrimmedString(entry.priority, '', 16).toLowerCase() as QuestionPriority;
      const priority: QuestionPriority = VALID_PRIORITIES.includes(priorityRaw)
        ? priorityRaw
        : 'medium';
      const reason = asTrimmedString(entry.reason, '', 400);
      questions.push({
        id: makeId('q', i),
        question: questionText,
        priority,
        reason,
        resolved: false,
      });
    }
  }

  const now = new Date().toISOString();

  return {
    ok: true,
    brief: {
      id: makeId('brief', 0),
      title,
      summary,
      sourceText: trimmedSource,
      requirements,
      deliverables,
      questions: sortQuestionsByPriority(questions),
      createdAt: now,
      updatedAt: now,
    },
  };
}

export function sortQuestionsByPriority(questions: ClientQuestion[]): ClientQuestion[] {
  return [...questions].sort((a, b) => {
    if (a.resolved !== b.resolved) return a.resolved ? 1 : -1;
    return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
  });
}

export function filterRequirements(
  requirements: RequirementItem[],
  filter: 'all' | RequirementStatus,
): RequirementItem[] {
  if (filter === 'all') return requirements;
  return requirements.filter((item) => item.status === filter);
}

export function countByStatus(requirements: RequirementItem[]): Record<RequirementStatus, number> {
  return requirements.reduce(
    (acc, item) => {
      acc[item.status] += 1;
      return acc;
    },
    { confirmed: 0, unclear: 0, missing: 0 },
  );
}

export function formatQuestionsAsText(brief: ProjectBrief): string {
  const ordered = sortQuestionsByPriority(brief.questions).filter((q) => !q.resolved);
  const list = ordered.length > 0 ? ordered : sortQuestionsByPriority(brief.questions);
  if (list.length === 0) {
    return `No open clarification questions for "${brief.title}".`;
  }
  const lines = [
    `Clarification Questions — ${brief.title}`,
    '',
    'Before we lock scope and send an estimate, could you confirm a few details?',
    '',
  ];
  list.forEach((q, idx) => {
    const tag = q.priority.charAt(0).toUpperCase() + q.priority.slice(1);
    lines.push(`${idx + 1}. [${tag}] ${q.question}`);
  });
  return lines.join('\n');
}

export function formatBriefAsText(brief: ProjectBrief): string {
  const counts = countByStatus(brief.requirements);
  const confirmed = brief.requirements.filter((r) => r.status === 'confirmed');
  const unclear = brief.requirements.filter((r) => r.status === 'unclear');
  const missing = brief.requirements.filter((r) => r.status === 'missing');

  const lines: string[] = [
    brief.title.toUpperCase(),
    brief.summary,
    '',
    `Overview: ${counts.confirmed} confirmed · ${counts.unclear} unclear · ${counts.missing} missing`,
    '',
  ];

  const appendGroup = (heading: string, items: RequirementItem[], includeEvidence: boolean) => {
    lines.push(heading.toUpperCase());
    if (items.length === 0) {
      lines.push('  None');
    } else {
      for (const item of items) {
        const evidencePart = includeEvidence && item.evidence ? ` — "${item.evidence}"` : '';
        lines.push(`  • ${item.title} (${item.category})${evidencePart}`);
        if (item.note) {
          lines.push(`    ${item.note}`);
        }
      }
    }
    lines.push('');
  };

  appendGroup('Confirmed', confirmed, true);
  appendGroup('Unclear', unclear, true);
  appendGroup('Missing', missing, false);

  lines.push('DELIVERABLES CHECKLIST');
  if (brief.deliverables.length === 0) {
    lines.push('  None');
  } else {
    for (const d of brief.deliverables) {
      const box = d.checked ? '[x]' : '[ ]';
      const statusLabel = d.status === 'confirmed' ? 'confirmed' : 'to confirm';
      lines.push(`  ${box} ${d.label} (${statusLabel})`);
    }
  }
  lines.push('');

  lines.push('CLIENT QUESTIONS');
  const sortedQs = sortQuestionsByPriority(brief.questions);
  if (sortedQs.length === 0) {
    lines.push('  None');
  } else {
    sortedQs.forEach((q, idx) => {
      const status = q.resolved ? ' [answered]' : '';
      lines.push(`  ${idx + 1}. [${q.priority.toUpperCase()}] ${q.question}${status}`);
    });
  }

  return lines.join('\n');
}
