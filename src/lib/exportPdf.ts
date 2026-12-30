import { jsPDF } from 'jspdf';
import type { ProjectBrief, RequirementItem } from '../types/brief';
import {
  FIELD_LIMITS,
  countByStatus,
  formatSafeDate,
  sortQuestionsByPriority,
  stripControlChars,
} from './briefSchema';

const NAVY: [number, number, number] = [216, 43, 30];
const BLUE: [number, number, number] = [23, 62, 165];
const BODY: [number, number, number] = [28, 22, 18];
const MUTED: [number, number, number] = [82, 70, 60];
const RULE: [number, number, number] = [216, 43, 30];
const MISSING_COLOR: [number, number, number] = [120, 106, 93];

const MAX_PDF_PAGES = 50;
const MAX_FILENAME_SLUG_LENGTH = 64;

const TYPOGRAPHY_REPLACEMENTS: Record<string, string> = {
  '\u2018': "'",
  '\u2019': "'",
  '\u201A': ',',
  '\u201C': '"',
  '\u201D': '"',
  '\u201E': '"',
  '\u2013': '-',
  '\u2014': ' - ',
  '\u2015': ' - ',
  '\u2022': '-',
  '\u2026': '...',
  '\u00B7': ' | ',
  '\u00A0': ' ',
  '\u2192': '->',
  '\u2190': '<-',
  '\u2713': '[x]',
  '\u2714': '[x]',
  '\u2726': '*',
};

/**
 * Sanitizes text strictly for jsPDF's WinAnsi Helvetica font:
 * - Strips control characters, zero-width characters, and Unicode bidi overrides.
 * - Normalizes common typographic punctuation to readable ASCII equivalents.
 * - Replaces unsupported non-Latin-1 glyphs deterministically so layout cannot corrupt.
 * - Enforces an upper character limit to prevent oversized document DoS.
 */
export function sanitizePdfText(
  raw: string | null | undefined,
  maxLen: number,
  multiline = false,
): string {
  if (typeof raw !== 'string') return '';
  const stripped = stripControlChars(raw, multiline);
  let out = '';
  let truncated = false;

  for (const ch of stripped) {
    if (out.length >= maxLen) {
      truncated = true;
      break;
    }

    const code = ch.codePointAt(0) ?? 0;

    // Strip zero-width joiners/spaces, BOM, and Latin-1 soft hyphen (U+00AD)
    if (
      code === 0x00ad ||
      code === 0x200b ||
      code === 0x200c ||
      code === 0x200d ||
      code === 0xfeff
    ) {
      continue;
    }

    if (TYPOGRAPHY_REPLACEMENTS[ch] !== undefined) {
      out += TYPOGRAPHY_REPLACEMENTS[ch];
      continue;
    }

    if (ch === '\n' && multiline) {
      out += '\n';
      continue;
    }
    if (ch === '\t') {
      out += ' ';
      continue;
    }

    // Printable ASCII (0x20..0x7E) and Latin-1 Supplement (0xA1..0xFF) are WinAnsi-safe
    if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa1 && code <= 0xff)) {
      out += ch;
      continue;
    }

    // Preserve a readable placeholder for non-Latin-1 glyphs (e.g. emojis, CJK)
    // without inserting raw surrogate bytes that garble jsPDF rendering.
    if (code > 0xff) {
      if (!out.endsWith('?')) {
        out += '?';
      }
    }
  }

  const trimmed = multiline
    ? out
        .split('\n')
        .map((line) => line.replace(/[ \t]+$/g, ''))
        .join('\n')
        .trim()
    : out.replace(/\s+/g, ' ').trim();

  if (truncated) {
    return `${trimmed.slice(0, Math.max(0, maxLen - 12))} [truncated]`;
  }
  return trimmed;
}

export function slugifyFileName(title: string): string {
  const clean = sanitizePdfText(title, FIELD_LIMITS.briefTitle, false)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_FILENAME_SLUG_LENGTH)
    .replace(/-+$/g, '');
  return clean || 'project-brief';
}

/**
 * Builds a text-only, layout-safe jsPDF document for a ProjectBrief.
 * Never interprets HTML, never embeds untrusted links/images, and paginates
 * every long text block line-by-line with a hard page limit.
 */
export function buildBriefPdfDocument(brief: ProjectBrief): jsPDF {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 48;
  const maxWidth = pageWidth - margin * 2;
  const bottomLimit = pageHeight - 52;
  let y = 52;
  let pageLimitHit = false;

  const safeTitle =
    sanitizePdfText(brief?.title, FIELD_LIMITS.briefTitle, false) || 'Untitled Brief';
  const safeSummary = sanitizePdfText(brief?.summary, FIELD_LIMITS.briefSummary, true);
  const safeSource = sanitizePdfText(brief?.sourceText, FIELD_LIMITS.sourceText, true);
  const requirements = Array.isArray(brief?.requirements)
    ? brief.requirements.slice(0, FIELD_LIMITS.maxRequirements)
    : [];
  const deliverables = Array.isArray(brief?.deliverables)
    ? brief.deliverables.slice(0, FIELD_LIMITS.maxDeliverables)
    : [];
  const questions = Array.isArray(brief?.questions)
    ? brief.questions.slice(0, FIELD_LIMITS.maxQuestions)
    : [];

  doc.setProperties({
    title: safeTitle,
    subject: 'Structured project brief',
    creator: 'BriefReady',
  });

  const ensureSpace = (needed: number): boolean => {
    if (pageLimitHit) return false;
    if (y + needed > bottomLimit) {
      if (doc.getNumberOfPages() >= MAX_PDF_PAGES) {
        pageLimitHit = true;
        return false;
      }
      doc.addPage();
      y = 52;
    }
    return true;
  };

  const writeWrappedLines = (
    text: string,
    width: number,
    lineHeight: number,
    x = margin,
  ) => {
    if (!text || pageLimitHit) return;
    const lines = doc.splitTextToSize(text, Math.max(40, width)) as string[];
    for (const line of lines) {
      if (!ensureSpace(lineHeight + 2)) return;
      doc.text(line, x, y);
      y += lineHeight;
    }
  };

  const drawRule = (color: [number, number, number] = RULE, thickness = 0.75) => {
    if (pageLimitHit) return;
    doc.setDrawColor(color[0], color[1], color[2]);
    doc.setLineWidth(thickness);
    doc.line(margin, y, pageWidth - margin, y);
  };

  // Top editorial kicker
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(BLUE[0], BLUE[1], BLUE[2]);
  doc.text('BRIEFREADY  |  STRUCTURED PROJECT BRIEF', margin, y);

  const dateStr = sanitizePdfText(formatSafeDate(brief?.updatedAt), 32, false);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
  doc.text(dateStr, pageWidth - margin, y, { align: 'right' });
  y += 26;

  // Title (wrapped safely line-by-line)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
  writeWrappedLines(safeTitle, maxWidth, 26);
  y += 4;

  // Summary (wrapped safely line-by-line)
  if (safeSummary) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.5);
    doc.setTextColor(BODY[0], BODY[1], BODY[2]);
    writeWrappedLines(safeSummary, maxWidth, 15);
    y += 14;
  }

  // Overview counts
  const counts = countByStatus(requirements);
  if (ensureSpace(24)) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
    writeWrappedLines(
      `${counts.confirmed} Confirmed | ${counts.unclear} Unclear | ${counts.missing} Missing | ${deliverables.length} Deliverables | ${questions.length} Questions`,
      maxWidth,
      12,
    );
    y += 4;
    drawRule(NAVY, 1.2);
    y += 22;
  }

  // Requirement section renderer
  const renderReqSection = (
    heading: string,
    items: RequirementItem[],
    accent: [number, number, number],
    showEvidence: boolean,
  ) => {
    if (!ensureSpace(48)) return;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(accent[0], accent[1], accent[2]);
    doc.text(`${heading.toUpperCase()} (${items.length})`, margin, y);
    y += 8;
    drawRule(RULE, 0.75);
    y += 16;

    if (items.length === 0) {
      if (ensureSpace(20)) {
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(9.5);
        doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
        doc.text('None listed.', margin, y);
        y += 20;
      }
      return;
    }

    for (const item of items) {
      if (pageLimitHit) return;
      const reqTitle = sanitizePdfText(item?.title, FIELD_LIMITS.reqTitle, false) || 'Untitled item';
      const reqCategory = sanitizePdfText(item?.category, FIELD_LIMITS.reqCategory, false) || 'Scope';
      const reqNote = sanitizePdfText(item?.note, FIELD_LIMITS.reqNote, false);
      const reqEvidence =
        showEvidence && item?.evidence
          ? sanitizePdfText(item.evidence, FIELD_LIMITS.reqEvidence, false)
          : '';

      if (!ensureSpace(28)) return;

      // Keep category cleanly right-aligned within a reserved column so titles never overlap it
      const categoryMaxWidth = 110;
      const categoryLines = doc.splitTextToSize(reqCategory, categoryMaxWidth) as string[];
      const categoryLabel = categoryLines[0] ?? 'Scope';

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
      doc.text(categoryLabel, pageWidth - margin, y, { align: 'right' });

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
      writeWrappedLines(reqTitle, maxWidth - categoryMaxWidth - 12, 14);

      if (reqNote) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.5);
        doc.setTextColor(BODY[0], BODY[1], BODY[2]);
        writeWrappedLines(reqNote, maxWidth - 12, 13);
      }

      if (reqEvidence) {
        const verifiedSuffix = item.evidenceVerified ? '' : ' [unverified quote]';
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(9);
        doc.setTextColor(accent[0], accent[1], accent[2]);
        writeWrappedLines(`Evidence: "${reqEvidence}"${verifiedSuffix}`, maxWidth - 12, 12);
        y += 2;
      }

      y += 10;
    }

    y += 8;
  };

  renderReqSection(
    'Confirmed',
    requirements.filter((r) => r?.status === 'confirmed'),
    NAVY,
    true,
  );
  renderReqSection(
    'Unclear',
    requirements.filter((r) => r?.status === 'unclear'),
    BLUE,
    true,
  );
  renderReqSection(
    'Missing',
    requirements.filter((r) => r?.status === 'missing'),
    MISSING_COLOR,
    false,
  );

  // Deliverables checklist
  if (ensureSpace(56)) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
    doc.text(`DELIVERABLES CHECKLIST (${deliverables.length})`, margin, y);
    y += 8;
    drawRule(RULE, 0.75);
    y += 16;

    if (deliverables.length === 0) {
      if (ensureSpace(20)) {
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(9.5);
        doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
        doc.text('No deliverables added yet.', margin, y);
        y += 20;
      }
    } else {
      for (const deliv of deliverables) {
        if (pageLimitHit) break;
        const label = sanitizePdfText(deliv?.label, FIELD_LIMITS.deliverableLabel, false) || 'Untitled deliverable';
        if (!ensureSpace(24)) break;

        // Minimal checkbox square
        doc.setDrawColor(NAVY[0], NAVY[1], NAVY[2]);
        doc.setLineWidth(0.8);
        doc.rect(margin, y - 8, 9, 9);
        if (deliv?.checked) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(8);
          doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
          doc.text('x', margin + 2.3, y - 1.2);
        }

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
        doc.text(deliv?.status === 'confirmed' ? 'Confirmed' : 'To confirm', pageWidth - margin, y, {
          align: 'right',
        });

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10);
        doc.setTextColor(BODY[0], BODY[1], BODY[2]);
        writeWrappedLines(label, maxWidth - 105, 14, margin + 18);
        y += 6;
      }
    }
    y += 10;
  }

  // Client Questions
  const sortedQs = sortQuestionsByPriority(questions);
  if (ensureSpace(56)) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(BLUE[0], BLUE[1], BLUE[2]);
    doc.text(`CLIENT CLARIFICATION QUESTIONS (${sortedQs.length})`, margin, y);
    y += 8;
    drawRule(RULE, 0.75);
    y += 16;

    if (sortedQs.length === 0) {
      if (ensureSpace(20)) {
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(9.5);
        doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
        doc.text('No clarification questions listed.', margin, y);
        y += 20;
      }
    } else {
      sortedQs.forEach((q, idx) => {
        if (pageLimitHit) return;
        const qText = sanitizePdfText(q?.question, FIELD_LIMITS.questionText, false);
        const rText = sanitizePdfText(q?.reason, FIELD_LIMITS.questionReason, false);
        if (!qText || !ensureSpace(24)) return;

        const priority = q?.priority === 'high' || q?.priority === 'medium' ? q.priority : 'low';
        const pColor = priority === 'high' ? BLUE : MUTED;
        const pLabel = q?.resolved ? 'Answered' : priority.charAt(0).toUpperCase() + priority.slice(1);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(pColor[0], pColor[1], pColor[2]);
        doc.text(pLabel, pageWidth - margin, y, { align: 'right' });

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10);
        doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
        writeWrappedLines(`${idx + 1}. ${qText}`, maxWidth - 70, 14);

        if (rText) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8.8);
          doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
          writeWrappedLines(rText, maxWidth - 20, 12, margin + 12);
        }
        y += 8;
      });
    }
  }

  // Original pasted request reference
  if (ensureSpace(56)) {
    y += 6;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    doc.text('ORIGINAL REQUEST TEXT', margin, y);
    y += 8;
    drawRule(RULE, 0.75);
    y += 15;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(BODY[0], BODY[1], BODY[2]);
    if (safeSource) {
      writeWrappedLines(safeSource, maxWidth, 13);
    } else {
      doc.setFont('helvetica', 'italic');
      doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
      doc.text('No source request text attached.', margin, y);
    }
  }

  if (pageLimitHit) {
    doc.setPage(MAX_PDF_PAGES);
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8);
    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    doc.text(
      `[Content truncated at ${MAX_PDF_PAGES} pages to keep document size safe.]`,
      margin,
      pageHeight - 36,
    );
  }

  // Page numbers
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    doc.text('BriefReady - Clarity before the first line of code.', margin, pageHeight - 24);
    doc.text(`${p} / ${totalPages}`, pageWidth - margin, pageHeight - 24, { align: 'right' });
  }

  return doc;
}

export function exportBriefToPdf(brief: ProjectBrief): void {
  const doc = buildBriefPdfDocument(brief);
  doc.save(`briefready-${slugifyFileName(brief?.title ?? '')}.pdf`);
}
