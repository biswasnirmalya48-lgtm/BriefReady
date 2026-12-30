import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApp, sanitizeForLog, type CreateAppOptions } from './server.ts';
import { verifyEvidenceQuote } from './src/lib/briefSchema.ts';

const VALID_REQUEST_TEXT =
  'Build a five-page portfolio website with a contact form. Launch by May 15. Make it look modern.';

const VALID_BRIEF_JSON = JSON.stringify({
  title: 'Five-Page Portfolio Website',
  summary: 'A five-page portfolio website with a contact form targeting a May 15 launch.',
  requirements: [
    {
      title: 'Page count',
      status: 'confirmed',
      category: 'Scope',
      evidence: 'five-page portfolio website',
      note: 'Explicitly stated.',
    },
    {
      title: 'Visual style',
      status: 'unclear',
      category: 'Design',
      evidence: 'modern',
      note: 'Subjective style term.',
    },
    {
      title: 'Budget range',
      status: 'missing',
      category: 'Budget',
      evidence: '',
      note: 'No budget mentioned.',
    },
  ],
  deliverables: [{ label: 'Contact form', status: 'confirmed' }],
  questions: [{ question: 'What is your target budget?', priority: 'high', reason: 'Missing budget.' }],
});

async function withServer(
  options: CreateAppOptions,
  fn: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const silentLogger = {
    error: () => {},
    warn: () => {},
  };
  const app = createApp({
    logger: silentLogger,
    apiRateLimitMax: 100,
    analyzeRateLimitMax: 100,
    ...options,
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  }
}

test('normal valid POST /api/analyze succeeds with security headers and no X-Powered-By', async () => {
  await withServer(
    {
      isProduction: true,
      enableCsp: true,
      analyzeFn: async () => VALID_BRIEF_JSON,
    },
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: VALID_REQUEST_TEXT }),
      });

      assert.equal(res.status, 200);
      assert.equal(res.headers.get('x-powered-by'), null);
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
      assert.equal(res.headers.get('cross-origin-resource-policy'), 'same-origin');
      assert.equal(res.headers.get('cache-control'), 'no-store');
      assert.equal(res.headers.get('x-frame-options'), null);
      assert.ok(res.headers.get('content-security-policy')?.includes("object-src 'none'"));
      assert.ok(res.headers.get('strict-transport-security')?.includes('max-age=31536000'));

      const body = (await res.json()) as {
        brief: {
          title: string;
          requirements: Array<{ status: string; evidence: string | null; evidenceVerified: boolean }>;
        };
      };
      assert.equal(body.brief.title, 'Five-Page Portfolio Website');
      assert.equal(body.brief.requirements[0].evidenceVerified, true);
      assert.equal(body.brief.requirements[2].status, 'missing');
      assert.equal(body.brief.requirements[2].evidence, null);
    },
  );
});

test('rejects invalid request bodies strictly with 400 JSON', async () => {
  await withServer({ analyzeFn: async () => VALID_BRIEF_JSON }, async (baseUrl) => {
    const invalidPayloads: unknown[] = [
      {},
      { text: 12345 },
      { text: ['build a website'] },
      { text: { $gt: '' } },
      { text: '          ' },
      { text: 'too short' },
      { text: 'a'.repeat(20001) },
      { text: VALID_REQUEST_TEXT, extraField: 'unexpected' },
      { text: 'Build a website\u0000with hidden null byte.' },
      ['array body'],
    ];

    for (const payload of invalidPayloads) {
      const res = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      assert.equal(res.status, 400, `Expected 400 for payload: ${JSON.stringify(payload).slice(0, 80)}`);
      const data = (await res.json()) as { error?: string };
      assert.ok(typeof data.error === 'string' && data.error.length > 0);
    }
  });
});

test('handles malformed JSON safely without HTML or stack traces', async () => {
  await withServer({ analyzeFn: async () => VALID_BRIEF_JSON }, async (baseUrl) => {
    for (const rawBody of ['{"text": broken', '"plain json string"', '42']) {
      const res = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: rawBody,
      });
      assert.equal(res.status, 400);
      assert.match(res.headers.get('content-type') ?? '', /application\/json/);
      const text = await res.text();
      assert.doesNotMatch(text, /SyntaxError|at\s+JSON\.parse|<html/i);
      const parsed = JSON.parse(text) as { error?: string };
      assert.equal(parsed.error, 'Invalid JSON request body.');
    }
  });
});

test('rejects oversized request bodies with 413 JSON', async () => {
  await withServer({ analyzeFn: async () => VALID_BRIEF_JSON }, async (baseUrl) => {
    const oversized = JSON.stringify({ text: 'x'.repeat(70 * 1024) });
    const res = await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: oversized,
    });
    assert.equal(res.status, 413);
    assert.match(res.headers.get('content-type') ?? '', /application\/json/);
    const data = (await res.json()) as { error?: string };
    assert.match(data.error ?? '', /too large/i);
  });
});

test('rejects unsupported content types with 415 JSON', async () => {
  await withServer({ analyzeFn: async () => VALID_BRIEF_JSON }, async (baseUrl) => {
    const cases: Array<{ headers: Record<string, string>; body: string }> = [
      { headers: { 'Content-Type': 'text/plain' }, body: VALID_REQUEST_TEXT },
      { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'text=hello+world' },
      { headers: {}, body: JSON.stringify({ text: VALID_REQUEST_TEXT }) },
    ];

    for (const testCase of cases) {
      const res = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: testCase.headers,
        body: testCase.body,
      });
      assert.equal(res.status, 415);
      const data = (await res.json()) as { error?: string };
      assert.match(data.error ?? '', /Unsupported Content-Type/i);
    }
  });
});

test('returns 405 for unsupported methods on /api/analyze and 404 for unknown /api routes', async () => {
  await withServer({ analyzeFn: async () => VALID_BRIEF_JSON }, async (baseUrl) => {
    const getRes = await fetch(`${baseUrl}/api/analyze`, { method: 'GET' });
    assert.equal(getRes.status, 405);
    assert.match(getRes.headers.get('allow') ?? '', /POST/);

    const missingRes = await fetch(`${baseUrl}/api/does-not-exist`, { method: 'GET' });
    assert.equal(missingRes.status, 404);
    const missingJson = (await missingRes.json()) as { error?: string };
    assert.equal(missingJson.error, 'API endpoint not found.');
  });
});

test('enforces restrictive CORS origins and rejects disallowed origins', async () => {
  await withServer(
    {
      allowedOrigins: ['https://approved.example.com'],
      analyzeFn: async () => VALID_BRIEF_JSON,
    },
    async (baseUrl) => {
      // Disallowed cross-origin
      const evilRes = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://evil.example.net',
        },
        body: JSON.stringify({ text: VALID_REQUEST_TEXT }),
      });
      assert.equal(evilRes.status, 403);
      assert.equal(evilRes.headers.get('access-control-allow-origin'), null);

      // Invalid origin syntax
      const badOriginRes = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'javascript:alert(1)',
        },
        body: JSON.stringify({ text: VALID_REQUEST_TEXT }),
      });
      assert.equal(badOriginRes.status, 403);

      // Approved origin preflight
      const preflightRes = await fetch(`${baseUrl}/api/analyze`, {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://approved.example.com',
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'Content-Type',
        },
      });
      assert.equal(preflightRes.status, 204);
      assert.equal(preflightRes.headers.get('access-control-allow-origin'), 'https://approved.example.com');
      assert.notEqual(preflightRes.headers.get('access-control-allow-origin'), '*');

      // Approved origin POST
      const okRes = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://approved.example.com',
        },
        body: JSON.stringify({ text: VALID_REQUEST_TEXT }),
      });
      assert.equal(okRes.status, 200);
      assert.equal(okRes.headers.get('access-control-allow-origin'), 'https://approved.example.com');

      // Same-origin matching server Host header
      const sameOriginRes = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
        },
        body: JSON.stringify({ text: VALID_REQUEST_TEXT }),
      });
      assert.equal(sameOriginRes.status, 200);
    },
  );
});

test('enforces rate limiting on /api/analyze', async () => {
  await withServer(
    {
      apiRateLimitMax: 20,
      analyzeRateLimitMax: 2,
      analyzeRateLimitWindowMs: 60000,
      analyzeFn: async () => VALID_BRIEF_JSON,
    },
    async (baseUrl) => {
      const send = () =>
        fetch(`${baseUrl}/api/analyze`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: VALID_REQUEST_TEXT }),
        });

      const r1 = await send();
      const r2 = await send();
      const r3 = await send();

      assert.equal(r1.status, 200);
      assert.equal(r2.status, 200);
      assert.equal(r3.status, 429);
      assert.ok(r3.headers.get('ratelimit') !== null);
      const data = (await r3.json()) as { error?: string };
      assert.match(data.error ?? '', /Too many/i);
    },
  );
});

test('missing API configuration returns safe 503 without exposing env variable names', async () => {
  await withServer({ apiKey: '' }, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: VALID_REQUEST_TEXT }),
    });
    assert.equal(res.status, 503);
    const bodyText = await res.text();
    assert.doesNotMatch(bodyText, /GEMINI_API_KEY|Settings > Secrets|process\.env/i);
    const data = JSON.parse(bodyText) as { error?: string };
    assert.match(data.error ?? '', /not configured/i);
  });
});

test('unexpected server errors never leak secrets, internal paths, or stack traces', async () => {
  const logged: string[] = [];
  const fakeSecret = 'AIzaSyFakeSecretValueForTesting123456';

  await withServer(
    {
      apiKey: fakeSecret,
      logger: {
        error: (msg: unknown) => logged.push(String(msg)),
        warn: () => {},
      },
      analyzeFn: async () => {
        throw new Error(`Database exploded using key ${fakeSecret} at /srv/internal/secrets.ts:42`);
      },
    },
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: VALID_REQUEST_TEXT }),
      });
      assert.equal(res.status, 500);
      const text = await res.text();
      assert.doesNotMatch(text, new RegExp(fakeSecret));
      assert.doesNotMatch(text, /Database exploded|\/srv\/internal|Error:/i);
      const data = JSON.parse(text) as { error?: string };
      assert.equal(data.error, 'An unexpected error occurred while analyzing the request. Please try again.');

      assert.ok(logged.length > 0);
      assert.doesNotMatch(logged.join(' '), new RegExp(fakeSecret));
      assert.match(logged.join(' '), /\[REDACTED/);
    },
  );
});

test('enforces request timeout and concurrency limits', async () => {
  await withServer(
    {
      requestTimeoutMs: 60,
      analyzeFn: async () => {
        await new Promise((resolve) => setTimeout(resolve, 250));
        return VALID_BRIEF_JSON;
      },
    },
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: VALID_REQUEST_TEXT }),
      });
      assert.equal(res.status, 504);
      const data = (await res.json()) as { error?: string };
      assert.match(data.error ?? '', /timed out/i);
    },
  );

  let releaseFirst!: () => void;
  const gate = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });

  await withServer(
    {
      maxConcurrentAnalyses: 1,
      analyzeFn: async () => {
        await gate;
        return VALID_BRIEF_JSON;
      },
    },
    async (baseUrl) => {
      const first = fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: VALID_REQUEST_TEXT }),
      });
      await new Promise((resolve) => setTimeout(resolve, 25));

      const second = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: VALID_REQUEST_TEXT }),
      });
      assert.equal(second.status, 503);

      releaseFirst();
      const firstRes = await first;
      assert.equal(firstRes.status, 200);
    },
  );
});

test('malformed upstream AI output returns 502 JSON safely', async () => {
  await withServer(
    {
      analyzeFn: async () => 'not valid json {{{',
    },
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: VALID_REQUEST_TEXT }),
      });
      assert.equal(res.status, 502);
    },
  );
});

test('sanitizeForLog redacts secrets, bearer tokens, and api key headers', () => {
  const out = sanitizeForLog(
    new Error('Failed with AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz123 Bearer eyJhbGciOiJIUzI1NiJ9 api_key=my_secret_123'),
    ['my_secret_123'],
  );
  assert.doesNotMatch(out, /AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz123/);
  assert.doesNotMatch(out, /eyJhbGciOiJIUzI1NiJ9/);
  assert.doesNotMatch(out, /my_secret_123/);
  assert.match(out, /\[REDACTED/);
});

test('verifyEvidenceQuote matches linearly without dynamic RegExp on heavy whitespace input', () => {
  const heavySource = `Start ${'   \n  '.repeat(200)}Target   quote\nacross   lines end.`;
  const start = Date.now();
  const match = verifyEvidenceQuote(heavySource, 'Target quote across lines');
  const elapsedMs = Date.now() - start;

  assert.equal(match.verified, true);
  assert.equal(match.matchedText, 'Target   quote\nacross   lines');
  assert.ok(elapsedMs < 200, `Expected fast linear match, got ${elapsedMs}ms`);
});
