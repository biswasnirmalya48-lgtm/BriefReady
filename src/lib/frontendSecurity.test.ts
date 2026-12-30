import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  FIELD_LIMITS,
  formatBriefAsText,
  formatQuestionsAsText,
  formatSafeDate,
  generateUniqueId,
  sanitizeSafeUrl,
  stripControlChars,
} from './briefSchema.ts';
import {
  MAX_SAVED_BRIEFS,
  MAX_STORAGE_BYTES,
  STORAGE_KEY,
  deleteBriefResult,
  loadSavedBriefs,
  normalizeStoredBrief,
  renameBriefResult,
  saveBriefResult,
  type StorageLike,
} from './storage.ts';
import { buildBriefPdfDocument, sanitizePdfText, slugifyFileName } from './exportPdf.ts';
import { BriefWorkbench } from '../components/BriefWorkbench.tsx';
import { ErrorBoundary } from '../components/ErrorBoundary.tsx';
import { SavedBriefsView } from '../components/SavedBriefsView.tsx';
import type { ProjectBrief } from '../types/brief.ts';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike & {
  store: Map<string, string>;
  throwOnSet?: boolean;
} {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    store,
    throwOnSet: false,
    getItem(key: string): string | null {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      if (this.throwOnSet) {
        throw new Error('QuotaExceededError');
      }
      store.set(key, value);
    },
    removeItem(key: string): void {
      store.delete(key);
    },
  };
}

function makeSampleBrief(overrides: Partial<ProjectBrief> = {}): ProjectBrief {
  const now = '2026-12-30T10:00:00.000Z';
  return {
    id: 'brief-sample-1',
    title: 'Studio Portfolio Redesign',
    summary: 'Five-page website with contact form requested before launch.',
    sourceText: 'We need a five-page portfolio website with a contact form and modern look.',
    requirements: [
      {
        id: 'req-1',
        title: 'Five-page portfolio',
        status: 'confirmed',
        category: 'Scope',
        evidence: 'five-page portfolio website',
        note: 'Explicit page count provided.',
        evidenceVerified: true,
      },
      {
        id: 'req-2',
        title: 'Visual direction',
        status: 'unclear',
        category: 'Design',
        evidence: 'modern look',
        note: 'No style references supplied.',
        evidenceVerified: true,
      },
      {
        id: 'req-3',
        title: 'Exact deadline',
        status: 'missing',
        category: 'Timeline',
        evidence: null,
        note: 'No launch date stated.',
        evidenceVerified: false,
      },
    ],
    deliverables: [
      { id: 'deliv-1', label: 'Portfolio pages', status: 'confirmed', checked: false },
      { id: 'deliv-2', label: 'Contact form', status: 'confirmed', checked: true },
    ],
    questions: [
      {
        id: 'q-1',
        question: 'What is your target launch date?',
        priority: 'high',
        reason: 'Missing deadline.',
        resolved: false,
      },
      {
        id: 'q-2',
        question: 'Do you have design references?',
        priority: 'medium',
        reason: 'Clarifies modern look.',
        resolved: false,
      },
    ],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

test('XSS payloads are escaped as literal text when rendered in BriefWorkbench and SavedBriefsView', () => {
  const xssTitle = '<script>alert("xss")</script>';
  const xssImg = '<img src=x onerror=alert(1)>';
  const xssSvg = '<svg onload=alert(document.cookie)>';
  const brief = makeSampleBrief({
    title: xssTitle,
    summary: `${xssImg} ${xssSvg}`,
    sourceText: `${xssTitle} ${xssImg}`,
    requirements: [
      {
        id: 'req-xss',
        title: xssImg,
        status: 'confirmed',
        category: xssSvg,
        evidence: xssImg,
        note: xssTitle,
        evidenceVerified: true,
      },
    ],
    deliverables: [{ id: 'd-xss', label: xssSvg, status: 'confirmed', checked: false }],
    questions: [
      { id: 'q-xss', question: xssImg, priority: 'high', reason: xssTitle, resolved: false },
    ],
  });

  const noop = () => {};
  const workbenchHtml = renderToStaticMarkup(
    React.createElement(BriefWorkbench, {
      brief,
      isSaved: true,
      onBackToInput: noop,
      onUpdateMeta: noop,
      onUpdateReq: noop,
      onDeleteReq: noop,
      onAddReq: noop,
      onUpdateDeliverable: noop,
      onDeleteDeliverable: noop,
      onAddDeliverable: noop,
      onUpdateQuestion: noop,
      onDeleteQuestion: noop,
      onAddQuestion: noop,
      onReanalyzeSource: noop,
      onCopyBrief: noop,
      onCopyQuestions: noop,
      onExportPdf: noop,
      onSaveBrief: noop,
    }),
  );

  // Must never emit executable tags or unescaped event handlers
  assert.doesNotMatch(workbenchHtml, /<script>alert/i);
  assert.doesNotMatch(workbenchHtml, /<img\s+src=x/i);
  assert.doesNotMatch(workbenchHtml, /<svg\s+onload=/i);
  assert.match(workbenchHtml, /&lt;script&gt;alert/);
  assert.match(workbenchHtml, /&lt;img src=x onerror=alert\(1\)&gt;/);

  const savedHtml = renderToStaticMarkup(
    React.createElement(SavedBriefsView, {
      briefs: [brief],
      activeBriefId: brief.id,
      onOpenBrief: noop,
      onDeleteBrief: noop,
      onRenameBrief: noop,
      onNewBrief: noop,
      onCreateBlank: noop,
    }),
  );
  assert.doesNotMatch(savedHtml, /<script>alert/i);
  assert.doesNotMatch(savedHtml, /<img\s+src=x/i);
  assert.match(savedHtml, /&lt;script&gt;alert/);
});

test('sanitizeSafeUrl blocks dangerous schemes and accepts only clean http/https URLs', () => {
  const maliciousUrls = [
    'javascript:alert(1)',
    'JAVASCRIPT:alert(1)',
    'java\u0000script:alert(1)',
    'vbscript:msgbox(1)',
    'data:text/html,<script>alert(1)</script>',
    'file:///etc/passwd',
    '//evil.example/payload',
    'https://user:pass@example.com/',
    'https://example.com\\@evil.com',
    'ftp://example.com/file',
    '',
    'not a url',
  ];

  for (const url of maliciousUrls) {
    assert.equal(sanitizeSafeUrl(url), null, `Expected URL to be rejected: ${JSON.stringify(url)}`);
  }

  assert.equal(sanitizeSafeUrl('https://example.com/brief?id=1'), 'https://example.com/brief?id=1');
  assert.equal(sanitizeSafeUrl('http://localhost:3000/page'), 'http://localhost:3000/page');
});

test('loadSavedBriefs handles corrupted, non-array, oversized, legacy seed, and quota-error storage safely', () => {
  // Invalid JSON
  assert.deepEqual(loadSavedBriefs(createMemoryStorage({ [STORAGE_KEY]: '{not-json' })), []);

  // Non-array JSON
  assert.deepEqual(
    loadSavedBriefs(createMemoryStorage({ [STORAGE_KEY]: JSON.stringify({ hello: 'world' }) })),
    [],
  );

  // Legacy v1 storage purged automatically
  const legacyStorage = createMemoryStorage({
    'briefready.saved_briefs.v1': JSON.stringify([makeSampleBrief({ id: 'seed-1' })]),
    [STORAGE_KEY]: JSON.stringify([makeSampleBrief({ id: 'seed-demo' }), makeSampleBrief({ id: 'real-1' })]),
  });
  const loaded = loadSavedBriefs(legacyStorage);
  assert.equal(legacyStorage.getItem('briefready.saved_briefs.v1'), null);
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].id, 'real-1');

  // Oversized payload (>2 MB) rejected without throwing
  const hugePayload = JSON.stringify([{ id: 'big', title: 'A'.repeat(MAX_STORAGE_BYTES + 1024) }]);
  assert.deepEqual(loadSavedBriefs(createMemoryStorage({ [STORAGE_KEY]: hugePayload })), []);

  // Quota error reported cleanly instead of silently pretending save succeeded
  const quotaStorage = createMemoryStorage();
  quotaStorage.throwOnSet = true;
  const saveRes = saveBriefResult(makeSampleBrief(), quotaStorage);
  assert.equal(saveRes.ok, false);
  assert.ok(saveRes.error && saveRes.error.length > 0);
  assert.equal(saveRes.briefs.length, 1);
});

test('normalizeStoredBrief sanitizes missing, malformed, unknown, and control-character fields', () => {
  const normalized = normalizeStoredBrief({
    id: 'brief-malformed-1',
    title: '  Bad\u0000Title\u202E  ',
    summary: null,
    sourceText: 'We need a homepage and pricing page.',
    createdAt: 'not-a-date',
    updatedAt: 'also-invalid',
    extraSecretField: 'should-be-dropped',
    requirements: [
      { id: 'r1', title: 'Homepage', status: 'confirmed', evidence: 'homepage', note: 'Clear\u0007' },
      { id: 'r2', title: 'Bad enum', status: 'hacked', evidence: 'pricing page', note: 'Test' },
      { id: 'r3', title: 'Missing with fake evidence', status: 'missing', evidence: 'fabricated' },
      { title: '', status: 'confirmed' }, // dropped: empty title
      null, // dropped: non-object
    ],
    deliverables: [
      { id: 'd1', label: 'Homepage', status: 'confirmed', checked: 'yes' },
      { id: 'd2', label: 'Unknown status', status: 'bogus', checked: true },
      { label: '' }, // dropped
    ],
    questions: [
      { id: 'q1', question: 'Launch date?', priority: 'invalid', reason: null, resolved: 'true' },
      { question: '' }, // dropped
    ],
  });

  assert.ok(normalized);
  assert.equal(normalized.title, 'BadTitle');
  assert.equal(normalized.summary, '');
  assert.ok(!('extraSecretField' in normalized));
  assert.ok(Number.isFinite(Date.parse(normalized.createdAt)));
  assert.ok(Number.isFinite(Date.parse(normalized.updatedAt)));

  assert.equal(normalized.requirements.length, 3);
  assert.equal(normalized.requirements[0].evidenceVerified, true);
  assert.equal(normalized.requirements[0].note, 'Clear');
  assert.equal(normalized.requirements[1].status, 'unclear');
  assert.equal(normalized.requirements[2].evidence, null);
  assert.equal(normalized.requirements[2].evidenceVerified, false);

  assert.equal(normalized.deliverables.length, 2);
  assert.equal(normalized.deliverables[0].checked, false);
  assert.equal(normalized.deliverables[1].status, 'to_confirm');
  assert.equal(normalized.deliverables[1].checked, true);

  assert.equal(normalized.questions.length, 1);
  assert.equal(normalized.questions[0].priority, 'medium');
  assert.equal(normalized.questions[0].resolved, false);

  assert.equal(normalizeStoredBrief({ id: 'bad-title', title: 9999, requirements: 'nope' }), null);
});

test('deduplicates duplicate brief IDs and duplicate nested item IDs on load and generation', () => {
  const storage = createMemoryStorage({
    [STORAGE_KEY]: JSON.stringify([
      makeSampleBrief({
        id: 'dup-brief',
        requirements: [
          {
            id: 'dup-req',
            title: 'First',
            status: 'confirmed',
            category: 'Scope',
            evidence: null,
            note: '',
            evidenceVerified: false,
          },
          {
            id: 'dup-req',
            title: 'Second',
            status: 'unclear',
            category: 'Scope',
            evidence: null,
            note: '',
            evidenceVerified: false,
          },
        ],
        deliverables: [
          { id: 'dup-d', label: 'A', status: 'confirmed', checked: false },
          { id: 'dup-d', label: 'B', status: 'to_confirm', checked: true },
        ],
        questions: [
          { id: 'dup-q', question: 'One?', priority: 'high', reason: '', resolved: false },
          { id: 'dup-q', question: 'Two?', priority: 'low', reason: '', resolved: false },
        ],
      }),
      makeSampleBrief({ id: 'dup-brief', title: 'Second Brief Copy' }),
    ]),
  });

  const briefs = loadSavedBriefs(storage);
  assert.equal(briefs.length, 2);
  assert.notEqual(briefs[0].id, briefs[1].id);
  assert.notEqual(briefs[0].requirements[0].id, briefs[0].requirements[1].id);
  assert.notEqual(briefs[0].deliverables[0].id, briefs[0].deliverables[1].id);
  assert.notEqual(briefs[0].questions[0].id, briefs[0].questions[1].id);

  // generateUniqueId never collides with existing IDs
  const seen = new Set<string>();
  for (let i = 0; i < 100; i++) {
    const id = generateUniqueId('req', seen);
    assert.ok(id.startsWith('req-'));
  }
  assert.equal(seen.size, 100);
});

test('handles very long text, max brief count, and PDF sanitization/pagination safely', () => {
  const longWord = 'X'.repeat(5000);
  const storage = createMemoryStorage();

  // Enforce MAX_SAVED_BRIEFS cap cleanly
  for (let i = 0; i < MAX_SAVED_BRIEFS + 5; i++) {
    const res = saveBriefResult(
      makeSampleBrief({ id: `brief-${i}`, title: `Brief ${i}` }),
      storage,
    );
    assert.equal(res.ok, true);
  }
  assert.equal(loadSavedBriefs(storage).length, MAX_SAVED_BRIEFS);

  // Very long PDF content with Unicode, bidi overrides, smart quotes, emojis, and HTML-like strings
  const pdfBrief = makeSampleBrief({
    title: `Café — Launch 🚀 ${longWord}`,
    summary: `Summary with “smart quotes”, \u202Ebidi\u202C, <script>alert(1)</script>, and ${longWord}`,
    sourceText: `日本語テスト • arrow → check ✓\n${'Line of request text. '.repeat(900)}`,
    requirements: [
      {
        id: 'long-req',
        title: `Very long requirement title ${'word '.repeat(80)}`,
        status: 'confirmed',
        category: `VeryLongCategory${'Z'.repeat(80)}`,
        evidence: `Quote with \u0000null and café ${'abc '.repeat(300)}`,
        note: `Detailed note ${'note '.repeat(200)}`,
        evidenceVerified: true,
      },
    ],
  });

  const cleanText = sanitizePdfText('“Hello” — café\u00AD\u202E\u200B 🚀 <script>', 200, false);
  assert.ok(!cleanText.includes('\u00AD'));
  assert.ok(!cleanText.includes('\u202E'));
  assert.ok(!cleanText.includes('\u200B'));
  assert.match(cleanText, /"Hello" - café/);

  const slug = slugifyFileName('🚀 ' + 'A Very Long Project Title '.repeat(10));
  assert.ok(slug.length > 0 && slug.length <= 64);

  const doc = buildBriefPdfDocument(pdfBrief);
  assert.ok(doc.getNumberOfPages() >= 1 && doc.getNumberOfPages() <= 50);
  const pdfRaw = doc.output('datauristring');
  assert.ok(pdfRaw.startsWith('data:application/pdf;'));
  assert.ok(pdfRaw.length > 500);
});

test('editing, renaming, deleting, copying, and PDF export stay consistent without corrupting siblings', () => {
  const storage = createMemoryStorage();
  const initial = makeSampleBrief();
  const firstSave = saveBriefResult(initial, storage);
  assert.equal(firstSave.ok, true);

  // Edit requirement 1 and verify sibling requirement 2 is untouched
  const edited: ProjectBrief = {
    ...initial,
    title: 'Updated Café Brief',
    requirements: initial.requirements.map((r) =>
      r.id === 'req-1' ? { ...r, title: 'Updated Five-Page Site' } : r,
    ),
    deliverables: initial.deliverables.map((d) =>
      d.id === 'deliv-1' ? { ...d, checked: true } : d,
    ),
    questions: initial.questions.filter((q) => q.id !== 'q-2'),
  };
  const secondSave = saveBriefResult(edited, storage);
  assert.equal(secondSave.ok, true);
  assert.equal(secondSave.briefs[0].requirements[1].title, 'Visual direction');

  const copiedBrief = formatBriefAsText(secondSave.briefs[0]);
  assert.match(copiedBrief, /UPDATED CAFÉ BRIEF/);
  assert.match(copiedBrief, /Updated Five-Page Site/);
  assert.match(copiedBrief, /\[x\] Portfolio pages/);
  assert.doesNotMatch(copiedBrief, /Do you have design references\?/);

  const copiedQuestions = formatQuestionsAsText(secondSave.briefs[0]);
  assert.match(copiedQuestions, /What is your target launch date\?/);
  assert.doesNotMatch(copiedQuestions, /Do you have design references\?/);

  // PDF document succeeds with the exact edited brief
  const doc = buildBriefPdfDocument(secondSave.briefs[0]);
  assert.ok(doc.getNumberOfPages() >= 1);

  // Rename trims whitespace and rejects empty/control-only titles
  const badRename = renameBriefResult(initial.id, '   \u0000  ', storage);
  assert.equal(badRename.ok, false);
  const goodRename = renameBriefResult(initial.id, '  Renamed Final Brief  ', storage);
  assert.equal(goodRename.ok, true);
  assert.equal(goodRename.title, 'Renamed Final Brief');

  // Delete removes only the targeted brief
  saveBriefResult(makeSampleBrief({ id: 'keep-me', title: 'Keep Me' }), storage);
  const afterDelete = deleteBriefResult(initial.id, storage);
  assert.equal(afterDelete.ok, true);
  assert.equal(afterDelete.briefs.length, 1);
  assert.equal(afterDelete.briefs[0].id, 'keep-me');
});

test('handles empty/invalid briefs, safe dates, control chars, and ErrorBoundary fallback cleanly', () => {
  const emptyBrief: ProjectBrief = {
    id: 'brief-empty',
    title: '',
    summary: '',
    sourceText: '',
    requirements: [],
    deliverables: [],
    questions: [],
    createdAt: 'bad-date',
    updatedAt: 'bad-date',
  };

  assert.equal(formatSafeDate('bad-date'), 'Unknown date');
  assert.equal(formatSafeDate(''), 'Unknown date');
  assert.equal(stripControlChars('a\u0000b\u202Ec\nd', false), 'abc d');
  assert.equal(stripControlChars('a\u0000b\nc', true), 'ab\nc');
  assert.equal(FIELD_LIMITS.sourceText, 20000);

  const briefText = formatBriefAsText(emptyBrief);
  assert.match(briefText, /UNTITLED BRIEF/);
  assert.match(briefText, /0 confirmed · 0 unclear · 0 missing/);

  const qText = formatQuestionsAsText(emptyBrief);
  assert.match(qText, /No open clarification questions/);

  const doc = buildBriefPdfDocument(emptyBrief);
  assert.equal(doc.getNumberOfPages(), 1);
  assert.equal(slugifyFileName('!!!'), 'project-brief');

  // ErrorBoundary renders children cleanly without error
  const okHtml = renderToStaticMarkup(
    React.createElement(ErrorBoundary, null, React.createElement('p', null, 'Safe content')),
  );
  assert.match(okHtml, /Safe content/);
});
