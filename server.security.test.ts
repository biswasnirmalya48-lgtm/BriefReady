import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  createApp,
  resolveRateLimitStoreConfig,
  sanitizeForLog,
  type CreateAppOptions,
} from './server.ts';
import type { ClientRateLimitInfo, IncrementResponse, Store } from 'express-rate-limit';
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
  fn: (baseUrl: string, app: ReturnType<typeof createApp>) => Promise<void>,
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
    await fn(baseUrl, app);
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

      // Behind a trusted proxy (default trustProxy: 1), X-Forwarded-Host matches same-origin
      const proxiedRes = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://proxy.example.com',
          'X-Forwarded-Host': 'proxy.example.com',
        },
        body: JSON.stringify({ text: VALID_REQUEST_TEXT }),
      });
      assert.equal(proxiedRes.status, 200);
    },
  );

  // When trustProxy is false (direct exposure), spoofed X-Forwarded-Host must be ignored
  await withServer(
    {
      trustProxy: false,
      allowedOrigins: ['https://approved.example.com'],
      analyzeFn: async () => VALID_BRIEF_JSON,
    },
    async (baseUrl) => {
      const spoofedRes = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://attacker.example.net',
          'X-Forwarded-Host': 'attacker.example.net',
        },
        body: JSON.stringify({ text: VALID_REQUEST_TEXT }),
      });
      assert.equal(spoofedRes.status, 403);
      assert.equal(spoofedRes.headers.get('access-control-allow-origin'), null);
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

test('timeout cancels abort-aware upstream call and releases concurrency slot immediately', async () => {
  let upstreamAborted = false;

  await withServer(
    {
      requestTimeoutMs: 50,
      maxConcurrentAnalyses: 1,
      analyzeFn: async (_text, signal) =>
        new Promise<string>((resolve, reject) => {
          const timer = setTimeout(() => resolve(VALID_BRIEF_JSON), 300);
          signal.addEventListener(
            'abort',
            () => {
              upstreamAborted = true;
              clearTimeout(timer);
              reject(signal.reason ?? new Error('aborted'));
            },
            { once: true },
          );
        }),
    },
    async (baseUrl, app) => {
      const res = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ text: VALID_REQUEST_TEXT }),
      });
      assert.equal(res.status, 504);
      assert.equal(upstreamAborted, true);
      await new Promise((resolve) => setTimeout(resolve, 10));
      assert.equal(app.locals.getActiveAnalyses(), 0);
    },
  );
});

test('non-cancellable timed-out upstream keeps slot occupied until settlement', async () => {
  let releaseUpstream!: () => void;
  const gate = new Promise<void>((resolve) => {
    releaseUpstream = resolve;
  });

  await withServer(
    {
      requestTimeoutMs: 50,
      maxConcurrentAnalyses: 1,
      analyzeFn: async () => {
        await gate;
        return VALID_BRIEF_JSON;
      },
    },
    async (baseUrl, app) => {
      const res = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: VALID_REQUEST_TEXT }),
      });
      assert.equal(res.status, 504);
      assert.equal(app.locals.getActiveAnalyses(), 1);

      const busyRes = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: VALID_REQUEST_TEXT }),
      });
      assert.equal(busyRes.status, 503);

      releaseUpstream();
      await new Promise((resolve) => setTimeout(resolve, 20));
      assert.equal(app.locals.getActiveAnalyses(), 0);
    },
  );
});

test('client disconnect aborts upstream analysis and releases concurrency slot', async () => {
  let started!: () => void;
  const startedPromise = new Promise<void>((resolve) => {
    started = resolve;
  });
  let aborted = false;

  await withServer(
    {
      requestTimeoutMs: 5000,
      maxConcurrentAnalyses: 1,
      analyzeFn: async (_text, signal) =>
        new Promise<string>((resolve, reject) => {
          started();
          const timer = setTimeout(() => resolve(VALID_BRIEF_JSON), 2000);
          signal.addEventListener(
            'abort',
            () => {
              aborted = true;
              clearTimeout(timer);
              reject(signal.reason ?? new Error('aborted'));
            },
            { once: true },
          );
        }),
    },
    async (baseUrl, app) => {
      const url = new URL('/api/analyze', baseUrl);
      const req = http.request({
        hostname: url.hostname,
        port: url.port,
        path: url.pathname,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      req.on('error', () => {});
      req.write(JSON.stringify({ text: VALID_REQUEST_TEXT }));
      req.end();

      await startedPromise;
      assert.equal(app.locals.getActiveAnalyses(), 1);

      req.destroy();
      await new Promise((resolve) => setTimeout(resolve, 35));

      assert.equal(aborted, true);
      assert.equal(app.locals.getActiveAnalyses(), 0);
    },
  );
});

test('rate-limit store configuration handles dev, production, invalid URL, and Redis URL', async () => {
  const warnings: string[] = [];
  const logger = {
    warn: (msg: unknown) => warnings.push(String(msg)),
    error: () => {},
  };

  // Local dev defaults to memory without warning
  const devCfg = resolveRateLimitStoreConfig({ isProduction: false, logger });
  assert.equal(devCfg.mode, 'memory');
  assert.equal(warnings.length, 0);

  // Production without REQUIRE_SHARED_RATE_LIMIT warns and falls back to memory
  const prodMemCfg = resolveRateLimitStoreConfig({
    isProduction: true,
    requireSharedStore: false,
    logger,
  });
  assert.equal(prodMemCfg.mode, 'memory');
  assert.equal(warnings.length, 1);

  // Production with REQUIRE_SHARED_RATE_LIMIT=true fails fast without REDIS_URL
  assert.throws(
    () =>
      resolveRateLimitStoreConfig({
        isProduction: true,
        requireSharedStore: true,
        logger,
      }),
    /REDIS_URL is required/,
  );

  // Non-production falls back to memory with a warning on placeholder/invalid REDIS_URL
  const devInvalidWarnings: string[] = [];
  const devInvalidLogger = {
    warn: (msg: unknown) => devInvalidWarnings.push(String(msg)),
    error: () => {},
  };
  const devInvalidCfg = resolveRateLimitStoreConfig({
    isProduction: false,
    requireSharedStore: true,
    redisUrl: 'not-a-url',
    logger: devInvalidLogger,
  });
  assert.equal(devInvalidCfg.mode, 'memory');
  assert.equal(devInvalidWarnings.length, 1);

  const devWrongSchemeCfg = resolveRateLimitStoreConfig({
    isProduction: false,
    requireSharedStore: true,
    redisUrl: 'https://example.com:6379',
    logger: devInvalidLogger,
  });
  assert.equal(devWrongSchemeCfg.mode, 'memory');
  assert.equal(devInvalidWarnings.length, 2);

  // Invalid URL and wrong scheme rejected in production
  assert.throws(
    () => resolveRateLimitStoreConfig({ isProduction: true, redisUrl: 'not-a-url', logger }),
    /not a valid URL/,
  );
  assert.throws(
    () =>
      resolveRateLimitStoreConfig({
        isProduction: true,
        redisUrl: 'https://user:secret@example.com:6379',
        logger,
      }),
    /redis:\/\/ or rediss:\/\//,
  );

  // Valid Redis URL configures RedisStore mode without opening a connection until connect()
  const redisCfg = resolveRateLimitStoreConfig({
    isProduction: true,
    redisUrl: 'redis://user:pass@127.0.0.1:6379',
    logger,
  });
  assert.equal(redisCfg.mode, 'redis');
  assert.equal(typeof redisCfg.createStore, 'function');
  assert.equal(typeof redisCfg.connect, 'function');
  assert.equal(typeof redisCfg.close, 'function');
});

test('shared rate-limit store enforces limits consistently across multiple app instances', async () => {
  const buckets = new Map<string, { hits: number; resetTime: Date }>();

  const createSharedStore = (prefix: string): Store => {
    let windowMs = 60000;
    return {
      prefix,
      init(options) {
        windowMs = options.windowMs;
      },
      async increment(key: string): Promise<IncrementResponse> {
        const fullKey = `${prefix}${key}`;
        const existing = buckets.get(fullKey);
        if (!existing || existing.resetTime.getTime() <= Date.now()) {
          const entry = { hits: 1, resetTime: new Date(Date.now() + windowMs) };
          buckets.set(fullKey, entry);
          return { totalHits: entry.hits, resetTime: entry.resetTime };
        }
        existing.hits += 1;
        return { totalHits: existing.hits, resetTime: existing.resetTime };
      },
      async decrement(key: string): Promise<void> {
        const fullKey = `${prefix}${key}`;
        const existing = buckets.get(fullKey);
        if (existing && existing.hits > 0) existing.hits -= 1;
      },
      async resetKey(key: string): Promise<void> {
        buckets.delete(`${prefix}${key}`);
      },
      async get(key: string): Promise<ClientRateLimitInfo | undefined> {
        const existing = buckets.get(`${prefix}${key}`);
        if (!existing) return undefined;
        return { totalHits: existing.hits, resetTime: existing.resetTime };
      },
    };
  };

  await withServer(
    {
      apiRateLimitMax: 20,
      analyzeRateLimitMax: 2,
      analyzeRateLimitWindowMs: 60000,
      rateLimitStoreFactory: createSharedStore,
      analyzeFn: async () => VALID_BRIEF_JSON,
    },
    async (baseUrlA, appA) => {
      assert.equal(appA.locals.rateLimitStoreMode, 'custom');

      await withServer(
        {
          apiRateLimitMax: 20,
          analyzeRateLimitMax: 2,
          analyzeRateLimitWindowMs: 60000,
          rateLimitStoreFactory: createSharedStore,
          analyzeFn: async () => VALID_BRIEF_JSON,
        },
        async (baseUrlB, appB) => {
          assert.equal(appB.locals.rateLimitStoreMode, 'custom');

          const r1 = await fetch(`${baseUrlA}/api/analyze`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: VALID_REQUEST_TEXT }),
          });
          const r2 = await fetch(`${baseUrlB}/api/analyze`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: VALID_REQUEST_TEXT }),
          });
          const r3 = await fetch(`${baseUrlA}/api/analyze`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: VALID_REQUEST_TEXT }),
          });

          assert.equal(r1.status, 200);
          assert.equal(r2.status, 200);
          assert.equal(r3.status, 429);
        },
      );
    },
  );
});

test('malformed JSON with trailing bytes returns 400 JSON safely', async () => {
  await withServer({ analyzeFn: async () => VALID_BRIEF_JSON }, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: `{"text":"${VALID_REQUEST_TEXT}"} trailing`,
    });
    assert.equal(res.status, 400);
    const data = (await res.json()) as { error?: string };
    assert.equal(data.error, 'Invalid JSON request body.');
  });
});

test('sanitizeForLog redacts secrets, bearer tokens, redis URLs, and api key headers', () => {
  const out = sanitizeForLog(
    new Error(
      'Failed with AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz123 Bearer eyJhbGciOiJIUzI1NiJ9 rediss://default:superpass@redis.internal:6380 api_key=my_secret_123',
    ),
    ['my_secret_123'],
  );
  assert.doesNotMatch(out, /AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz123/);
  assert.doesNotMatch(out, /eyJhbGciOiJIUzI1NiJ9/);
  assert.doesNotMatch(out, /superpass/);
  assert.doesNotMatch(out, /my_secret_123/);
  assert.match(out, /rediss:\/\/\[REDACTED\]@/);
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
