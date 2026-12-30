import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countByStatus,
  filterRequirements,
  formatBriefAsText,
  formatQuestionsAsText,
  sortQuestionsByPriority,
  splitSourceForHighlight,
  validateAndNormalizeBrief,
  verifyEvidenceQuote,
} from './briefSchema';

const SAMPLE_SOURCE =
  'Build a modern website quickly.\nNeed it before the spring launch. Budget is flexible.\nLet me know the cost.';

test('verifyEvidenceQuote matches verbatim text case-insensitively and across newlines', () => {
  const exact = verifyEvidenceQuote(SAMPLE_SOURCE, 'Budget is flexible.');
  assert.equal(exact.verified, true);
  assert.equal(exact.matchedText, 'Budget is flexible.');

  const wrapped = verifyEvidenceQuote(SAMPLE_SOURCE, 'quickly. Need it before');
  assert.equal(wrapped.verified, true);
  assert.equal(wrapped.matchedText, 'quickly.\nNeed it before');

  const fabricated = verifyEvidenceQuote(SAMPLE_SOURCE, 'Needs Stripe checkout and login');
  assert.equal(fabricated.verified, false);
  assert.equal(fabricated.start, -1);
});

test('splitSourceForHighlight segments matching quote cleanly', () => {
  const segments = splitSourceForHighlight(SAMPLE_SOURCE, 'modern website');
  assert.equal(segments.length, 3);
  assert.equal(segments[0].highlighted, false);
  assert.equal(segments[1].highlighted, true);
  assert.equal(segments[1].text, 'modern website');
  assert.equal(segments[2].highlighted, false);

  const missingSegments = splitSourceForHighlight(SAMPLE_SOURCE, 'not present');
  assert.equal(missingSegments.length, 1);
  assert.equal(missingSegments[0].highlighted, false);
});

test('validateAndNormalizeBrief enforces null evidence on missing items and verifies quotes', () => {
  const result = validateAndNormalizeBrief(
    {
      title: 'Spring Launch Website',
      summary: 'A website requested before spring launch with flexible budget.',
      requirements: [
        {
          title: 'Spring launch target',
          status: 'confirmed',
          category: 'Timeline',
          evidence: 'before the spring launch',
          note: 'Explicit target event mentioned.',
        },
        {
          title: 'Visual style',
          status: 'unclear',
          category: 'Design',
          evidence: 'modern website',
          note: 'No style references supplied.',
        },
        {
          title: 'Page list',
          status: 'missing',
          category: 'Scope',
          evidence: 'should be stripped',
          note: 'Pages are not listed anywhere.',
        },
        {
          title: 'Invented quote test',
          status: 'confirmed',
          category: 'Technical',
          evidence: 'Use Next.js and PostgreSQL',
          note: 'Hallucinated evidence test.',
        },
      ],
      deliverables: [
        { label: 'Homepage', status: 'to_confirm' },
        { label: 'Cost estimate', status: 'confirmed' },
      ],
      questions: [
        { question: 'Who writes copy?', priority: 'medium', reason: 'Content owner missing.' },
        { question: 'What is the exact launch date?', priority: 'high', reason: 'Timeline ambiguous.' },
      ],
    },
    SAMPLE_SOURCE,
  );

  assert.equal(result.ok, true);
  if (!result.ok) return;

  assert.equal(result.brief.requirements.length, 4);
  assert.equal(result.brief.requirements[0].evidenceVerified, true);
  assert.equal(result.brief.requirements[1].evidenceVerified, true);
  // Missing item MUST NOT carry evidence
  assert.equal(result.brief.requirements[2].evidence, null);
  assert.equal(result.brief.requirements[2].evidenceVerified, false);
  // Non-matching quote is clearly flagged unverified
  assert.equal(result.brief.requirements[3].evidenceVerified, false);
  // Questions sorted high priority first
  assert.equal(result.brief.questions[0].priority, 'high');
  assert.equal(result.brief.questions[1].priority, 'medium');
});

test('validateAndNormalizeBrief rejects malformed inputs cleanly', () => {
  assert.equal(validateAndNormalizeBrief(null, SAMPLE_SOURCE).ok, false);
  assert.equal(validateAndNormalizeBrief({ requirements: [] }, SAMPLE_SOURCE).ok, false);
  assert.equal(validateAndNormalizeBrief({ requirements: [{ title: 'X' }] }, '').ok, false);
});

test('counts, filters, question sorting, and text formatting produce expected output', () => {
  const result = validateAndNormalizeBrief(
    {
      title: 'Test Brief',
      summary: 'Short summary.',
      requirements: [
        { title: 'A', status: 'confirmed', category: 'Scope', evidence: 'modern website', note: 'Clear.' },
        { title: 'B', status: 'unclear', category: 'Budget', evidence: 'Budget is flexible', note: 'Range needed.' },
        { title: 'C', status: 'missing', category: 'Content', evidence: null, note: 'Not mentioned.' },
      ],
      deliverables: [{ label: 'Homepage', status: 'to_confirm' }],
      questions: [
        { question: 'Low q?', priority: 'low', reason: 'r' },
        { question: 'High q?', priority: 'high', reason: 'r' },
      ],
    },
    SAMPLE_SOURCE,
  );
  assert.equal(result.ok, true);
  if (!result.ok) return;

  assert.deepEqual(countByStatus(result.brief.requirements), {
    confirmed: 1,
    unclear: 1,
    missing: 1,
  });
  assert.equal(filterRequirements(result.brief.requirements, 'unclear').length, 1);

  const lowQ = result.brief.questions.find((q) => q.priority === 'low')!;
  const highQ = result.brief.questions.find((q) => q.priority === 'high')!;
  const sortedWithResolved = sortQuestionsByPriority([
    { ...highQ, resolved: true },
    lowQ,
  ]);
  assert.equal(sortedWithResolved[0].question, 'Low q?');
  assert.equal(sortedWithResolved[1].question, 'High q?');

  const briefText = formatBriefAsText(result.brief);
  assert.match(briefText, /TEST BRIEF/);
  assert.match(briefText, /1 confirmed · 1 unclear · 1 missing/);

  const qText = formatQuestionsAsText(result.brief);
  assert.match(qText, /1\. \[High\] High q\?/);
});
