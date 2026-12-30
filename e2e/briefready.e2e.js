async (page) => {
  const baseUrl = new URL(page.url()).origin;
  const STORAGE_KEY = 'briefready.saved_briefs.v2';

  const assert = (condition, message) => {
    if (!condition) {
      throw new Error(`Assertion failed: ${message}`);
    }
  };

  const assertEqual = (actual, expected, message) => {
    if (actual !== expected) {
      throw new Error(
        `${message} — expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
      );
    }
  };

  const assertMatch = (text, regex, message) => {
    if (!regex.test(String(text ?? ''))) {
      throw new Error(`${message} — expected ${regex} to match ${JSON.stringify(String(text ?? '').slice(0, 300))}`);
    }
  };

  const assertNotMatch = (text, regex, message) => {
    if (regex.test(String(text ?? ''))) {
      throw new Error(`${message} — expected ${regex} NOT to match ${JSON.stringify(String(text ?? '').slice(0, 300))}`);
    }
  };

  const readDownloadBytes = async (download) => {
    const stream = await download.createReadStream();
    if (!stream) {
      throw new Error('Could not open read stream for downloaded file.');
    }
    const chunks = [];
    for await (const chunk of stream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  };

  const resetApp = async (seedLocalStorage = null) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.evaluate(
      ({ key, seed }) => {
        window.localStorage.clear();
        window.sessionStorage.clear();
        delete window.__xssExecuted;
        delete window.__copiedTexts;
        if (seed !== null) {
          window.localStorage.setItem(key, typeof seed === 'string' ? seed : JSON.stringify(seed));
        }
      },
      { key: STORAGE_KEY, seed: seedLocalStorage },
    );
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'BRIEFREADY', level: 1 }).waitFor({ state: 'visible' });
  };

  const makeMockBrief = (sourceText, overrides = {}) => {
    const now = '2026-12-30T10:30:00.000Z';
    return {
      id: 'brief-e2e-main',
      title: 'Northside Bakery Website Redesign',
      summary:
        'A five-page bakery website with online cake ordering requested, with unclear visual direction and missing launch deadline.',
      sourceText,
      requirements: [
        {
          id: 'req-confirmed-1',
          title: 'Five-page website',
          status: 'confirmed',
          category: 'Scope',
          evidence: 'five-page website',
          note: 'Explicit page count stated in client message.',
          evidenceVerified: true,
        },
        {
          id: 'req-confirmed-2',
          title: 'Online cake ordering',
          status: 'confirmed',
          category: 'Features',
          evidence: 'online cake ordering form',
          note: 'Client explicitly requested an ordering form.',
          evidenceVerified: true,
        },
        {
          id: 'req-unclear-1',
          title: 'Modern warm look',
          status: 'unclear',
          category: 'Design',
          evidence: 'modern and warm feel',
          note: 'Subjective aesthetic direction with no reference sites provided.',
          evidenceVerified: true,
        },
        {
          id: 'req-missing-1',
          title: 'Exact launch date',
          status: 'missing',
          category: 'Timeline',
          evidence: null,
          note: 'No calendar deadline stated in the request.',
          evidenceVerified: false,
        },
      ],
      deliverables: [
        { id: 'deliv-1', label: 'Five responsive website pages', status: 'confirmed', checked: false },
        { id: 'deliv-2', label: 'Online cake ordering form', status: 'confirmed', checked: false },
        { id: 'deliv-3', label: 'Visual moodboard for approval', status: 'to_confirm', checked: false },
      ],
      questions: [
        {
          id: 'q-1',
          question: 'What is your target launch date?',
          priority: 'high',
          reason: 'Timeline is missing from the initial request.',
          resolved: false,
        },
        {
          id: 'q-2',
          question: 'Do you have 2-3 reference websites for the warm modern style?',
          priority: 'medium',
          reason: 'Clarifies subjective design wording.',
          resolved: false,
        },
        {
          id: 'q-3',
          question: 'Will you manage hosting and domain renewals after launch?',
          priority: 'low',
          reason: 'Ownership after handoff is not stated.',
          resolved: false,
        },
      ],
      createdAt: now,
      updatedAt: now,
      ...overrides,
    };
  };

  // Track uncaught runtime exceptions and CSP violations across the whole session.
  const pageErrors = [];
  const cspViolations = [];
  const onPageError = (err) => pageErrors.push(err?.message || String(err));
  page.on('pageerror', onPageError);

  const installCspListener = async () => {
    await page.addInitScript(() => {
      window.__cspViolations = window.__cspViolations || [];
      document.addEventListener('securitypolicyviolation', (e) => {
        window.__cspViolations.push(`${e.violatedDirective}: ${e.blockedURI}`);
      });
    });
  };
  await installCspListener();

  // Track every real response observed on /api/* during tests that hit the backend.
  const apiHeadersObserved = [];
  const results = [];

  const runTest = async (name, fn) => {
    const start = Date.now();
    try {
      await fn();
      results.push({ name, status: 'pass', durationMs: Date.now() - start });
    } catch (err) {
      let screenshotPath = null;
      try {
        const slug = name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 48);
        screenshotPath = `.playwright-cli/e2e/fail-${slug}.png`;
        await page.screenshot({ path: screenshotPath, fullPage: true });
      } catch {
        screenshotPath = null;
      }
      results.push({
        name,
        status: 'fail',
        durationMs: Date.now() - start,
        error: err?.message || String(err),
        screenshot: screenshotPath,
      });
    }
  };

  try {
    // -----------------------------------------------------------------------
    // 1. Main end-to-end user journey (Steps 1-13)
    // -----------------------------------------------------------------------
    await runTest('Main user journey: analyze, inspect, edit, add, delete, save, reload, copy, export PDF', async () => {
      await resetApp();

      // Capture clipboard writes reliably even in headless Chromium contexts.
      await page.evaluate(() => {
        window.__copiedTexts = [];
        try {
          Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: {
              writeText: async (text) => {
                window.__copiedTexts.push(String(text));
              },
              readText: async () => window.__copiedTexts[window.__copiedTexts.length - 1] ?? '',
            },
          });
        } catch {
          // If browser blocks redefining clipboard, rely on native API below.
        }
      });

      const realisticRequest =
        'Hi! We need a five-page website for Northside Bakery with an online cake ordering form. We want a modern and warm feel, and would love to discuss pricing soon.';
      let capturedRequestBody = null;

      await page.route('**/api/analyze', async (route) => {
        const req = route.request();
        assertEqual(req.method(), 'POST', 'Analyze request must use POST');
        capturedRequestBody = req.postDataJSON();
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ brief: makeMockBrief(realisticRequest) }),
        });
      });

      // Step 2 & 3: Fill realistic project brief and submit for analysis
      const input = page.getByLabel('Client message, email, or note');
      await input.fill(realisticRequest);
      await page.getByRole('button', { name: 'Analyze Request' }).click();

      // Step 4: Verify Confirmed, Unclear, and Missing requirements & verified evidence
      await page.getByLabel('Brief title').waitFor({ state: 'visible' });
      assertEqual(capturedRequestBody?.text, realisticRequest, 'Submitted text must match user input');
      assertEqual(
        await page.getByLabel('Brief title').inputValue(),
        'Northside Bakery Website Redesign',
        'Brief title should match analyzed brief',
      );

      const confirmedSection = page.getByRole('region', { name: 'Confirmed' });
      const unclearSection = page.getByRole('region', { name: 'Unclear' });
      const missingSection = page.getByRole('region', { name: 'Missing' });
      await confirmedSection.getByRole('button', { name: 'Five-page website', exact: true }).waitFor({ state: 'visible' });
      await confirmedSection.getByRole('button', { name: 'Online cake ordering', exact: true }).waitFor({ state: 'visible' });
      await unclearSection.getByRole('button', { name: 'Modern warm look', exact: true }).waitFor({ state: 'visible' });
      await missingSection.getByText('Exact launch date', { exact: true }).waitFor({ state: 'visible' });
      const verifiedBadges = await confirmedSection.getByText('· verified', { exact: true }).count();
      assertEqual(verifiedBadges, 2, 'Both confirmed requirements must show verified evidence');

      // Step 5: Verify deliverables and client questions tabs
      const briefPane = page.getByRole('region', { name: 'Structured brief' });
      await page.getByRole('tab', { name: /^Deliverables/ }).click();
      await briefPane.getByText('Five responsive website pages', { exact: true }).waitFor({ state: 'visible' });
      await briefPane.getByText('Online cake ordering form', { exact: true }).waitFor({ state: 'visible' });
      await briefPane.getByText('Visual moodboard for approval', { exact: true }).waitFor({ state: 'visible' });

      // Check off one deliverable and verify counter updates
      await briefPane.getByRole('checkbox', { name: 'Mark Five responsive website pages as checked' }).click();
      await briefPane.getByText('1 of 3 checked', { exact: true }).waitFor({ state: 'visible' });

      await page.getByRole('tab', { name: /^Questions/ }).click();
      await briefPane.getByText('What is your target launch date?').waitFor({ state: 'visible' });
      await briefPane.getByText('(3 open)', { exact: true }).waitFor({ state: 'visible' });

      // Step 6: Edit an existing requirement
      await page.getByRole('tab', { name: /^Requirements/ }).click();
      await page.getByRole('button', { name: 'Edit Five-page website' }).click();
      await page.getByLabel('Edit requirement title').fill('Five-page bakery site');
      await page.getByLabel('Edit note').fill('Confirmed five pages: Home, Menu, Cakes, About, Contact.');
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await confirmedSection.getByRole('button', { name: 'Five-page bakery site', exact: true }).waitFor({ state: 'visible' });
      // Sibling must remain untouched
      await confirmedSection.getByRole('button', { name: 'Online cake ordering', exact: true }).waitFor({ state: 'visible' });

      // Step 7: Add a new requirement and delete an existing requirement
      await page.getByRole('button', { name: 'Add item' }).click();
      await page.getByLabel('Requirement title').fill('Allergen labeling policy');
      await page.getByLabel('Requirement classification').selectOption('missing');
      await page.getByLabel('Requirement category').fill('Compliance');
      await page.getByLabel('Requirement note').fill('Needed before publishing cake ingredients.');
      await page.getByRole('button', { name: 'Save item' }).click();
      await missingSection.getByText('Allergen labeling policy', { exact: true }).waitFor({ state: 'visible' });

      await page.getByRole('button', { name: 'Delete Modern warm look' }).click();
      await unclearSection.getByRole('button', { name: 'Modern warm look', exact: true }).waitFor({ state: 'hidden' });

      // Step 8: Save brief explicitly and confirm Saved nav count
      await page.getByRole('button', { name: /^(Save|Saved)$/ }).click();
      await page.getByRole('status').waitFor({ state: 'visible' });
      await page.getByRole('button', { name: 'Saved (1)' }).waitFor({ state: 'visible' });

      // Step 9: Reload the application
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.getByRole('button', { name: 'Saved (1)' }).waitFor({ state: 'visible' });

      // Step 10: Open saved brief and verify persistence across reload
      await page.getByRole('button', { name: 'Saved (1)' }).click();
      await page.getByRole('heading', { name: 'Saved briefs' }).waitFor({ state: 'visible' });
      await page.getByRole('button', { name: 'Open', exact: true }).click();

      await page.getByLabel('Brief title').waitFor({ state: 'visible' });
      assertEqual(
        await page.getByLabel('Brief title').inputValue(),
        'Northside Bakery Website Redesign',
        'Title should persist after reload',
      );
      await page.getByRole('region', { name: 'Confirmed' }).getByRole('button', { name: 'Five-page bakery site', exact: true }).waitFor({ state: 'visible' });
      await page.getByRole('region', { name: 'Missing' }).getByText('Allergen labeling policy', { exact: true }).waitFor({ state: 'visible' });
      assertEqual(
        await page.getByRole('region', { name: 'Unclear' }).getByRole('button', { name: 'Modern warm look', exact: true }).count(),
        0,
        'Deleted requirement must remain deleted after reload',
      );
      await page.getByRole('tab', { name: /^Deliverables/ }).click();
      await page.getByText('1 of 3 checked').waitFor({ state: 'visible' });

      // Step 11: Copy updated brief and verify exact clipboard content reflects edits
      await page.evaluate(() => {
        window.__copiedTexts = [];
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: {
            writeText: async (text) => {
              window.__copiedTexts.push(String(text));
            },
            readText: async () => window.__copiedTexts[window.__copiedTexts.length - 1] ?? '',
          },
        });
      });
      await page.getByRole('button', { name: 'Copy brief' }).click();
      await page.getByRole('status').getByText(/copied/i).waitFor({ state: 'visible' });
      const copiedText = await page.evaluate(() => window.__copiedTexts[window.__copiedTexts.length - 1] ?? '');
      assertMatch(copiedText, /NORTHSIDE BAKERY WEBSITE REDESIGN/, 'Copied brief must include title');
      assertMatch(copiedText, /Five-page bakery site/, 'Copied brief must include edited requirement');
      assertMatch(copiedText, /Allergen labeling policy/, 'Copied brief must include added requirement');
      assertMatch(copiedText, /\[x\] Five responsive website pages/, 'Copied brief must include checked deliverable');
      assertNotMatch(copiedText, /Modern warm look/, 'Copied brief must exclude deleted requirement');

      // Step 12 & 13: Export PDF and verify downloaded file exists, is non-empty, and is valid PDF
      const downloadPromise = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Export PDF' }).click();
      const download = await downloadPromise;
      const filename = download.suggestedFilename();
      assertMatch(filename, /^briefready-northside-bakery-website-redesign\.pdf$/, 'PDF filename should be slugified safely');
      const pdfBytes = await readDownloadBytes(download);
      assert(pdfBytes.length > 500, `PDF should be non-empty (>500 bytes), got ${pdfBytes.length}`);
      const pdfHeader = pdfBytes.subarray(0, 5).toString('ascii');
      const pdfTail = pdfBytes.subarray(Math.max(0, pdfBytes.length - 32)).toString('ascii');
      assertEqual(pdfHeader, '%PDF-', 'Downloaded file must start with %PDF- signature');
      assertMatch(pdfTail, /%%EOF/, 'Downloaded file must end with %%EOF trailer');
    });

    // -----------------------------------------------------------------------
    // 2. Empty, too-short, and extremely long input validation
    // -----------------------------------------------------------------------
    await runTest('Negative: empty, too-short, and extremely long input handling', async () => {
      await resetApp();
      let apiCalls = 0;
      await page.route('**/api/analyze', async (route) => {
        apiCalls += 1;
        await route.abort();
      });

      // Empty submit
      await page.getByRole('button', { name: 'Analyze Request' }).click();
      await page.getByRole('alert').getByText(/Paste a project request/i).waitFor({ state: 'visible' });
      assertEqual(apiCalls, 0, 'Empty input must not call /api/analyze');

      // Too-short submit
      const input = page.getByLabel('Client message, email, or note');
      await input.fill('hi');
      await page.getByRole('button', { name: 'Analyze Request' }).click();
      await page.getByRole('alert').getByText(/at least a short sentence/i).waitFor({ state: 'visible' });
      assertEqual(apiCalls, 0, 'Too-short input must not call /api/analyze');

      // Extremely long input (25,000 chars) capped cleanly to 20,000
      const oversized = 'A'.repeat(25000);
      await input.fill(oversized);
      const actualLen = (await input.inputValue()).length;
      assertEqual(actualLen, 20000, 'Textarea must enforce 20,000 character cap');
      await page.getByText('20,000 / 20,000 chars').waitFor({ state: 'visible' });
    });

    // -----------------------------------------------------------------------
    // 3. Malformed AI responses
    // -----------------------------------------------------------------------
    await runTest('Negative: malformed, incomplete, and invalid-JSON AI responses fail safely', async () => {
      await resetApp();
      const validText = 'We need a two-page marketing website with a contact form and pricing table.';
      const input = page.getByLabel('Client message, email, or note');

      const cases = [
        {
          label: 'invalid JSON',
          fulfill: { status: 200, contentType: 'application/json', body: '{not-valid-json' },
        },
        {
          label: 'null brief',
          fulfill: { status: 200, contentType: 'application/json', body: JSON.stringify({ brief: null }) },
        },
        {
          label: 'incomplete brief object',
          fulfill: {
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ brief: { title: 'Missing ID and arrays' } }),
          },
        },
      ];

      for (const c of cases) {
        await page.unrouteAll({ behavior: 'ignoreErrors' });
        await page.route('**/api/analyze', (route) => route.fulfill(c.fulfill));
        await input.fill(validText);
        await page.getByRole('button', { name: 'Analyze Request' }).click();
        await page.getByRole('alert').waitFor({ state: 'visible' });
        const savedRaw = await page.evaluate((k) => window.localStorage.getItem(k), STORAGE_KEY);
        assertEqual(savedRaw, null, `Malformed case (${c.label}) must not save broken brief to localStorage`);
      }
    });

    // -----------------------------------------------------------------------
    // 4. API failures (500), rate limit (429), and network disconnection
    // -----------------------------------------------------------------------
    await runTest('Negative: handles HTTP 500, HTTP 429 rate-limit, and network disconnection safely', async () => {
      await resetApp();
      const input = page.getByLabel('Client message, email, or note');
      const requestText = 'Please build a client portal with login, invoices, and document downloads.';

      // 500 with fake secret/stack trace -> frontend must sanitize message
      await page.route('**/api/analyze', (route) =>
        route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({
            error: 'GEMINI_API_KEY=AIzaFakeSecretKey1234567890 at handler (/app/server.ts:42:9)',
          }),
        }),
      );
      await input.fill(requestText);
      await page.getByRole('button', { name: 'Analyze Request' }).click();
      const alert500 = await page.getByRole('alert').textContent();
      assertNotMatch(alert500, /AIzaFakeSecret|GEMINI_API_KEY|server\.ts:42/, 'UI error must scrub secrets and stack traces');
      assertMatch(alert500, /Could not analyze/i, 'UI should show friendly fallback message');

      // 429 Rate limit
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await page.route('**/api/analyze', (route) =>
        route.fulfill({
          status: 429,
          contentType: 'application/json',
          body: JSON.stringify({
            error: 'Too many analysis requests. Please wait a moment and try again.',
          }),
        }),
      );
      await page.getByRole('button', { name: 'Analyze Request' }).click();
      await page.getByRole('alert').getByText(/Too many analysis requests/i).waitFor({ state: 'visible' });

      // Network disconnection
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await page.route('**/api/analyze', (route) => route.abort('internetdisconnected'));
      await page.getByRole('button', { name: 'Analyze Request' }).click();
      await page.getByRole('alert').getByText(/Network error/i).waitFor({ state: 'visible' });
    });

    // -----------------------------------------------------------------------
    // 5. Repeated submissions / in-flight analyzing guard
    // -----------------------------------------------------------------------
    await runTest('Edge case: repeated submission is blocked while analysis is in flight', async () => {
      await resetApp();
      const requestText = 'Need a landing page for our SaaS launch with pricing tiers and FAQ section.';
      let requestCount = 0;
      let releaseAnalysis = null;
      const inFlightGate = new Promise((resolve) => {
        releaseAnalysis = resolve;
      });
      let notifyStarted = null;
      const requestStarted = new Promise((resolve) => {
        notifyStarted = resolve;
      });

      await page.route('**/api/analyze', async (route) => {
        requestCount += 1;
        notifyStarted();
        await inFlightGate;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ brief: makeMockBrief(requestText, { id: 'brief-inflight' }) }),
        });
      });

      await page.getByLabel('Client message, email, or note').fill(requestText);
      await page.getByRole('button', { name: 'Analyze Request' }).click();
      await requestStarted;

      // Immediately transitions to analyzing state and hides submit button while request is open
      await page.getByRole('heading', { name: 'Drafting your brief...' }).waitFor({ state: 'visible' });
      assertEqual(
        await page.getByRole('button', { name: 'Analyze Request' }).count(),
        0,
        'Submit button must be hidden while analysis is running',
      );

      // Release the mocked response deterministically (no arbitrary timer)
      releaseAnalysis();

      // Wait for completion
      await page.getByLabel('Brief title').waitFor({ state: 'visible' });
      assertEqual(requestCount, 1, 'Only one /api/analyze request should be sent');
      await page.getByRole('button', { name: 'Saved (1)' }).waitFor({ state: 'visible' });
    });

    // -----------------------------------------------------------------------
    // 6. Duplicate IDs & saved-brief isolation
    // -----------------------------------------------------------------------
    await runTest('Edge case: duplicate brief IDs and nested item IDs are deduplicated and isolated', async () => {
      const dupSource = 'Duplicate test brief with alpha feature and beta feature.';
      const seedBriefs = [
        {
          id: 'dup-brief-id',
          title: 'First Duplicate Brief',
          summary: 'Alpha summary',
          sourceText: dupSource,
          requirements: [
            {
              id: 'dup-req',
              title: 'Alpha requirement',
              status: 'confirmed',
              category: 'Scope',
              evidence: 'alpha feature',
              note: 'First note',
              evidenceVerified: true,
            },
            {
              id: 'dup-req',
              title: 'Beta requirement',
              status: 'confirmed',
              category: 'Scope',
              evidence: 'beta feature',
              note: 'Second note',
              evidenceVerified: true,
            },
          ],
          deliverables: [
            { id: 'dup-d', label: 'Alpha deliverable', status: 'confirmed', checked: false },
            { id: 'dup-d', label: 'Beta deliverable', status: 'to_confirm', checked: true },
          ],
          questions: [
            { id: 'dup-q', question: 'First question?', priority: 'high', reason: '', resolved: false },
            { id: 'dup-q', question: 'Second question?', priority: 'medium', reason: '', resolved: false },
          ],
          createdAt: '2026-12-30T09:00:00.000Z',
          updatedAt: '2026-12-30T09:00:00.000Z',
        },
        {
          id: 'dup-brief-id',
          title: 'Second Duplicate Brief',
          summary: 'Isolated second brief',
          sourceText: 'Completely separate client request for second brief.',
          requirements: [],
          deliverables: [],
          questions: [],
          createdAt: '2026-12-30T09:10:00.000Z',
          updatedAt: '2026-12-30T09:10:00.000Z',
        },
      ];

      await resetApp(seedBriefs);
      await page.getByRole('button', { name: 'Saved (2)' }).click();
      await page.getByText('First Duplicate Brief').waitFor({ state: 'visible' });
      await page.getByText('Second Duplicate Brief').waitFor({ state: 'visible' });

      // Open first brief and delete Alpha requirement — Beta must survive
      await page.getByText('First Duplicate Brief').click();
      await page.getByRole('button', { name: 'Delete Alpha requirement' }).click();
      await page.getByText('Alpha requirement').waitFor({ state: 'hidden' });
      await page.getByText('Beta requirement').waitFor({ state: 'visible' });

      // Return to Saved and delete only First Duplicate Brief — Second must survive
      await page.getByRole('button', { name: 'Saved (2)' }).click();
      await page.getByRole('button', { name: 'Delete First Duplicate Brief' }).click();
      await page.getByText('First Duplicate Brief').waitFor({ state: 'hidden' });
      await page.getByText('Second Duplicate Brief').waitFor({ state: 'visible' });
      await page.getByRole('button', { name: 'Saved (1)' }).waitFor({ state: 'visible' });

      // Verify stored brief IDs are unique and second brief stayed intact
      const persisted = await page.evaluate((k) => JSON.parse(window.localStorage.getItem(k) || '[]'), STORAGE_KEY);
      assertEqual(persisted.length, 1, 'Exactly one brief should remain after deleting the first');
      assertEqual(persisted[0].title, 'Second Duplicate Brief', 'Remaining brief must be the untouched sibling');
    });

    // -----------------------------------------------------------------------
    // 7. Corrupted localStorage & unexpected reload recovery
    // -----------------------------------------------------------------------
    await runTest('Edge case: corrupted and oversized localStorage recover gracefully', async () => {
      // Invalid JSON
      await resetApp('{corrupted-json');
      await page.getByRole('button', { name: 'Saved', exact: true }).waitFor({ state: 'visible' });
      await page.getByRole('button', { name: 'Saved', exact: true }).click();
      await page.getByRole('heading', { name: 'Nothing saved yet' }).waitFor({ state: 'visible' });

      // Non-array JSON with malformed fields
      await resetApp(JSON.stringify({ not: 'an-array', bad: 123 }));
      await page.getByRole('button', { name: 'Saved', exact: true }).waitFor({ state: 'visible' });

      // Corrupted entry with non-string title must be rejected rather than shown as a phantom brief
      await resetApp(JSON.stringify([{ id: 'bad-only', title: 9999, requirements: 'nope' }]));
      await page.getByRole('button', { name: 'Saved', exact: true }).waitFor({ state: 'visible' });

      // Oversized localStorage payload (>2 MB) must be rejected cleanly
      const oversizedPayload = JSON.stringify([{ id: 'huge', title: 'X'.repeat(2 * 1024 * 1024 + 512) }]);
      await resetApp(oversizedPayload);
      await page.getByRole('button', { name: 'Saved', exact: true }).waitFor({ state: 'visible' });

      // Unexpected reload during an active analyzed brief retains saved data
      const reloadReq = 'Need a two-page studio portfolio website with a contact form.';
      await page.route('**/api/analyze', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            brief: makeMockBrief(reloadReq, { id: 'brief-reload-safe', title: 'Reload Safe Brief' }),
          }),
        });
      });
      await page.getByLabel('Client message, email, or note').fill(reloadReq);
      await page.getByRole('button', { name: 'Analyze Request' }).click();
      await page.getByLabel('Brief title').waitFor({ state: 'visible' });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.getByRole('button', { name: 'Saved (1)' }).waitFor({ state: 'visible' });
      await page.getByRole('button', { name: 'Saved (1)' }).click();
      await page.getByText('Reload Safe Brief', { exact: true }).waitFor({ state: 'visible' });
    });

    // -----------------------------------------------------------------------
    // 8. Special chars, Unicode, XSS payloads, URL safety & safe PDF export
    // -----------------------------------------------------------------------
    await runTest('Security: XSS payloads, malicious URLs, Unicode, and bidi chars render and export safely', async () => {
      await resetApp();
      const xssScript = '<script>window.__xssExecuted=true;alert("xss")</script>';
      const xssImg = '<img src=x onerror="window.__xssExecuted=true">';
      const xssSvg = '<svg onload="window.__xssExecuted=true"></svg>';
      const maliciousUrl = 'javascript:alert(1)';
      const dataUrl = 'data:text/html,<script>window.__xssExecuted=true</script>';
      const unicodeText = `Café — launch 🚀 日本語 \u202Ebidi\u202C “smart quotes” ${xssScript} ${xssImg} ${xssSvg} ${maliciousUrl} ${dataUrl}`;

      await page.route('**/api/analyze', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            brief: makeMockBrief(unicodeText, {
              id: 'brief-xss-test',
              title: `Café ${xssScript}`,
              summary: `${xssImg} ${maliciousUrl} “smart” \u202Eoverride\u202C`,
              requirements: [
                {
                  id: 'req-xss',
                  title: xssImg,
                  status: 'confirmed',
                  category: 'Security',
                  evidence: xssImg,
                  note: `${xssSvg} ${dataUrl}`,
                  evidenceVerified: true,
                },
              ],
              deliverables: [
                { id: 'd-xss', label: `🚀 ${xssScript}`, status: 'confirmed', checked: false },
              ],
              questions: [
                { id: 'q-xss', question: `Verify ${maliciousUrl}?`, priority: 'high', reason: xssSvg, resolved: false },
              ],
            }),
          }),
        });
      });

      await page.getByLabel('Client message, email, or note').fill(unicodeText);
      await page.getByRole('button', { name: 'Analyze Request' }).click();
      await page.getByLabel('Brief title').waitFor({ state: 'visible' });

      // Check DOM and window state
      const domAudit = await page.evaluate(() => {
        const unsafeLinks = Array.from(document.querySelectorAll('a[href]'))
          .map((a) => a.getAttribute('href') || '')
          .filter((href) => /^\s*(javascript|vbscript|data):/i.test(href));
        const injectedImgs = document.querySelectorAll('img[src="x"], img[onerror]').length;
        const injectedSvgs = document.querySelectorAll('svg[onload]').length;
        const bodyText = document.body.innerText || '';
        return {
          xssExecuted: Boolean(window.__xssExecuted),
          unsafeLinks,
          injectedImgs,
          injectedSvgs,
          hasLiteralImgPayload: bodyText.includes('<img src=x onerror='),
        };
      });

      assertEqual(domAudit.xssExecuted, false, 'XSS payload must never execute');
      assertEqual(domAudit.unsafeLinks.length, 0, 'No unsafe javascript:/vbscript:/data: links may exist');
      assertEqual(domAudit.injectedImgs, 0, 'No injected <img onerror> element may exist in DOM');
      assertEqual(domAudit.injectedSvgs, 0, 'No injected <svg onload> element may exist in DOM');
      assertEqual(domAudit.hasLiteralImgPayload, true, 'Payload should render safely as escaped literal text');

      // Export PDF containing HTML/XSS/Unicode and verify zero script execution & valid PDF output
      const downloadPromise = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Export PDF' }).click();
      const download = await downloadPromise;
      const pdfBytes = await readDownloadBytes(download);
      assert(pdfBytes.length > 500, 'XSS/Unicode PDF export must still produce a valid non-empty PDF');
      assertEqual(pdfBytes.subarray(0, 5).toString('ascii'), '%PDF-', 'Exported PDF header must remain valid');
      assertMatch(download.suggestedFilename(), /^briefready-[a-z0-9-]{1,64}\.pdf$/, 'Exported PDF filename must be sanitized');
      assertEqual(
        await page.evaluate(() => Boolean(window.__xssExecuted)),
        false,
        'PDF export must not execute HTML/script payloads',
      );
    });

    // -----------------------------------------------------------------------
    // 9. Real backend security headers, secret non-exposure & bundle audit
    // -----------------------------------------------------------------------
    await runTest('Security: no Gemini API key, secrets, or stack traces in real API, bundles, or storage', async () => {
      await resetApp();

      // Call REAL backend endpoints (no route mock active)
      const backendCheck = await page.evaluate(async () => {
        const resAnalyze = await fetch('/api/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: 'Build a five-page brochure site with contact form.' }),
        });
        const analyzeBody = await resAnalyze.text();

        const resNotFound = await fetch('/api/does-not-exist');
        const notFoundBody = await resNotFound.text();

        const scriptUrls = Array.from(document.querySelectorAll('script[src]')).map((s) => s.src);
        const bundleMatches = [];
        for (const src of scriptUrls) {
          if (!src.startsWith(window.location.origin)) continue;
          const r = await fetch(src);
          const txt = await r.text();
          if (/AIza[0-9A-Za-z_-]{20,}|GEMINI_API_KEY|x-goog-api-key|REDIS_URL/.test(txt)) {
            bundleMatches.push(src);
          }
        }

        const storageDump = [
          ...Object.entries(window.localStorage),
          ...Object.entries(window.sessionStorage),
        ]
          .map(([k, v]) => `${k}=${v}`)
          .join('\n');

        return {
          analyzeStatus: resAnalyze.status,
          analyzeBody,
          nosniff: resAnalyze.headers.get('x-content-type-options'),
          cacheControl: resAnalyze.headers.get('cache-control'),
          notFoundStatus: resNotFound.status,
          notFoundBody,
          scriptCount: scriptUrls.length,
          bundleMatches,
          storageHasSecret: /AIza[0-9A-Za-z_-]{20,}|GEMINI_API_KEY|REDIS_URL/.test(storageDump),
        };
      });

      apiHeadersObserved.push({
        nosniff: backendCheck.nosniff,
        cacheControl: backendCheck.cacheControl,
      });

      assertEqual(backendCheck.nosniff, 'nosniff', 'API must send X-Content-Type-Options: nosniff');
      assertMatch(backendCheck.cacheControl || '', /no-store/i, 'API must send Cache-Control: no-store');
      assertEqual(backendCheck.notFoundStatus, 404, 'Unknown /api route must return JSON 404');
      assertNotMatch(
        backendCheck.analyzeBody,
        /AIza[0-9A-Za-z_-]{16,}|GEMINI_API_KEY|REDIS_URL|at\s+\S+\s+\(/,
        'Real /api/analyze response must never leak keys or stack traces',
      );
      assertNotMatch(
        backendCheck.notFoundBody,
        /AIza[0-9A-Za-z_-]{16,}|GEMINI_API_KEY|REDIS_URL|at\s+\S+\s+\(/,
        'Real /api/does-not-exist response must never leak keys or stack traces',
      );
      assert(backendCheck.scriptCount >= 1, 'Expected at least one loaded script bundle to scan');
      assertEqual(
        backendCheck.bundleMatches.length,
        0,
        `Frontend JS bundles must not contain secrets or API key env names: ${backendCheck.bundleMatches.join(', ')}`,
      );
      assertEqual(backendCheck.storageHasSecret, false, 'Browser storage must never contain API keys or secrets');

      const recordedCsp = await page.evaluate(() => Array.isArray(window.__cspViolations) ? window.__cspViolations : []);
      for (const v of recordedCsp) cspViolations.push(v);
      assertEqual(cspViolations.length, 0, `Unexpected CSP violations: ${cspViolations.join('; ')}`);
    });
  } finally {
    page.off('pageerror', onPageError);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  }

  const passed = results.filter((r) => r.status === 'pass').length;
  const failed = results.filter((r) => r.status === 'fail').length;

  return {
    baseUrl,
    total: results.length,
    passed,
    failed,
    pageErrors,
    cspViolations,
    apiHeadersObserved,
    results,
  };
}
