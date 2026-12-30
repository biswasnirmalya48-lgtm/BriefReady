import { jsPDF } from 'jspdf';
import type { ProjectBrief, RequirementItem } from '../types/brief';
import { countByStatus, sortQuestionsByPriority } from './briefSchema';

const NAVY: [number, number, number] = [216, 43, 30];
const BLUE: [number, number, number] = [23, 62, 165];
const BODY: [number, number, number] = [28, 22, 18];
const MUTED: [number, number, number] = [82, 70, 60];
const RULE: [number, number, number] = [216, 43, 30];
const MISSING_COLOR: [number, number, number] = [120, 106, 93];

function slugifyFileName(title: string): string {
  const clean = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean || 'project-brief';
}

export function exportBriefToPdf(brief: ProjectBrief): void {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 48;
  const maxWidth = pageWidth - margin * 2;
  let y = 52;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 52) {
      doc.addPage();
      y = 52;
    }
  };

  const drawRule = (color: [number, number, number] = RULE, thickness = 0.75) => {
    doc.setDrawColor(color[0], color[1], color[2]);
    doc.setLineWidth(thickness);
    doc.line(margin, y, pageWidth - margin, y);
  };

  // Top editorial kicker
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(BLUE[0], BLUE[1], BLUE[2]);
  doc.text('BRIEFREADY  ·  STRUCTURED PROJECT BRIEF', margin, y);

  const dateStr = new Date(brief.updatedAt).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
  doc.text(dateStr, pageWidth - margin, y, { align: 'right' });
  y += 26;

  // Title
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
  const titleLines = doc.splitTextToSize(brief.title, maxWidth);
  doc.text(titleLines, margin, y);
  y += titleLines.length * 26 + 4;

  // Summary
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(BODY[0], BODY[1], BODY[2]);
  const summaryLines = doc.splitTextToSize(brief.summary, maxWidth);
  doc.text(summaryLines, margin, y);
  y += summaryLines.length * 15 + 14;

  // Overview counts
  const counts = countByStatus(brief.requirements);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
  doc.text(
    `${counts.confirmed} Confirmed   ·   ${counts.unclear} Unclear   ·   ${counts.missing} Missing   ·   ${brief.deliverables.length} Deliverables   ·   ${brief.questions.length} Questions`,
    margin,
    y,
  );
  y += 12;
  drawRule(NAVY, 1.2);
  y += 24;

  // Requirement section renderer
  const renderReqSection = (
    heading: string,
    items: RequirementItem[],
    accent: [number, number, number],
    showEvidence: boolean,
  ) => {
    ensureSpace(56);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(accent[0], accent[1], accent[2]);
    doc.text(`${heading.toUpperCase()} (${items.length})`, margin, y);
    y += 8;
    drawRule(RULE, 0.75);
    y += 16;

    if (items.length === 0) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(9.5);
      doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
      doc.text('None listed.', margin, y);
      y += 20;
      return;
    }

    for (const item of items) {
      const noteLines = item.note ? doc.splitTextToSize(item.note, maxWidth - 12) : [];
      const evText = showEvidence && item.evidence ? `Evidence: "${item.evidence}"` : '';
      const evLines = evText ? doc.splitTextToSize(evText, maxWidth - 12) : [];
      const estHeight = 16 + noteLines.length * 13 + evLines.length * 12 + 12;
      ensureSpace(estHeight);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
      doc.text(item.title, margin, y);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
      doc.text(item.category, pageWidth - margin, y, { align: 'right' });
      y += 14;

      if (noteLines.length > 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.5);
        doc.setTextColor(BODY[0], BODY[1], BODY[2]);
        doc.text(noteLines, margin, y);
        y += noteLines.length * 13;
      }

      if (evLines.length > 0) {
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(9);
        doc.setTextColor(accent[0], accent[1], accent[2]);
        doc.text(evLines, margin, y + 1);
        y += evLines.length * 12 + 2;
      }

      y += 10;
    }

    y += 8;
  };

  renderReqSection(
    'Confirmed',
    brief.requirements.filter((r) => r.status === 'confirmed'),
    NAVY,
    true,
  );
  renderReqSection(
    'Unclear',
    brief.requirements.filter((r) => r.status === 'unclear'),
    BLUE,
    true,
  );
  renderReqSection(
    'Missing',
    brief.requirements.filter((r) => r.status === 'missing'),
    MISSING_COLOR,
    false,
  );

  // Deliverables checklist
  ensureSpace(64);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
  doc.text(`DELIVERABLES CHECKLIST (${brief.deliverables.length})`, margin, y);
  y += 8;
  drawRule(RULE, 0.75);
  y += 16;

  if (brief.deliverables.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9.5);
    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    doc.text('No deliverables added yet.', margin, y);
    y += 20;
  } else {
    for (const deliv of brief.deliverables) {
      const labelLines = doc.splitTextToSize(deliv.label, maxWidth - 105);
      ensureSpace(labelLines.length * 14 + 10);

      // Minimal checkbox square
      doc.setDrawColor(NAVY[0], NAVY[1], NAVY[2]);
      doc.setLineWidth(0.8);
      doc.rect(margin, y - 8, 9, 9);
      if (deliv.checked) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
        doc.text('x', margin + 2.3, y - 1.2);
      }

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(BODY[0], BODY[1], BODY[2]);
      doc.text(labelLines, margin + 18, y);

      doc.setFontSize(8.5);
      doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
      doc.text(deliv.status === 'confirmed' ? 'Confirmed' : 'To confirm', pageWidth - margin, y, {
        align: 'right',
      });

      y += labelLines.length * 14 + 8;
    }
  }
  y += 10;

  // Client Questions
  const sortedQs = sortQuestionsByPriority(brief.questions);
  ensureSpace(64);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(BLUE[0], BLUE[1], BLUE[2]);
  doc.text(`CLIENT CLARIFICATION QUESTIONS (${sortedQs.length})`, margin, y);
  y += 8;
  drawRule(RULE, 0.75);
  y += 16;

  if (sortedQs.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9.5);
    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    doc.text('No clarification questions listed.', margin, y);
    y += 20;
  } else {
    sortedQs.forEach((q, idx) => {
      const qLines = doc.splitTextToSize(`${idx + 1}. ${q.question}`, maxWidth - 65);
      const rLines = q.reason ? doc.splitTextToSize(q.reason, maxWidth - 20) : [];
      ensureSpace(qLines.length * 14 + rLines.length * 12 + 12);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
      doc.text(qLines, margin, y);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      const pColor = q.priority === 'high' ? BLUE : MUTED;
      doc.setTextColor(pColor[0], pColor[1], pColor[2]);
      const pLabel = q.resolved ? 'Answered' : q.priority.charAt(0).toUpperCase() + q.priority.slice(1);
      doc.text(pLabel, pageWidth - margin, y, { align: 'right' });
      y += qLines.length * 14;

      if (rLines.length > 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.8);
        doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
        doc.text(rLines, margin + 12, y);
        y += rLines.length * 12;
      }
      y += 9;
    });
  }

  // Original pasted request reference
  ensureSpace(72);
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
  const srcLines = doc.splitTextToSize(brief.sourceText, maxWidth);
  for (const line of srcLines) {
    ensureSpace(14);
    doc.text(line, margin, y);
    y += 13;
  }

  // Page numbers
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    doc.text('BriefReady — Clarity before the first line of code.', margin, pageHeight - 24);
    doc.text(`${p} / ${totalPages}`, pageWidth - margin, pageHeight - 24, { align: 'right' });
  }

  doc.save(`briefready-${slugifyFileName(brief.title)}.pdf`);
}
