import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {
  createApp,
  createGracefulShutdown,
  isBlockedStaticPath,
  mountStaticAssets,
  parseTrustProxy,
  validateProductionConfig,
  type CreateAppOptions,
} from './server.ts';

const VALID_REQUEST_TEXT =
  'Build a five-page marketing website with pricing and a contact form by June 10.';

const VALID_BRIEF_JSON = JSON.stringify({
  title: 'Marketing Website',
  summary: 'Five-page marketing website targeting June 10.',
  requirements: [
    {
      title: 'Page count',
      status: 'confirmed',
      category: 'Scope',
      evidence: 'five-page marketing website',
      note: 'Explicitly stated.',
    },
  ],
  deliverables: [{ label: 'Contact form', status: 'confirmed' }],
  questions: [],
});

async function withServer(
  options: CreateAppOptions,
  fn: (
    baseUrl: string,
    app: ReturnType<typeof createApp>,
    server: http.Server,
  ) => Promise<void>,
  customizeApp?: (app: ReturnType<typeof createApp>) => void,
): Promise<void> {
  const silentLogger = { error: () => {}, warn: () => {} };
  const app = createApp({
    logger: silentLogger,
    apiRateLimitMax: 100,
    analyzeRateLimitMax: 100,
    ...options,
  });
  customizeApp?.(app);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl, app, server);
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function createTempDistDir(): { dir: string; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'briefready-dist-test-'));
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'src', 'assets'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><html><body>BriefReady</body></html>');
  fs.writeFileSync(path.join(dir, 'assets', 'app-abc123.js'), 'console.log("ok");');
  fs.writeFileSync(path.join(dir, 'assets', 'app-abc123.js.map'), '{"version":3}');
  fs.writeFileSync(path.join(dir, 'src', 'assets', 'logo.svg'), '<svg></svg>');
  fs.writeFileSync(path.join(dir, '.env'), 'GEMINI_API_KEY=should_never_be_served');
  return {
    dir,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

test('validateProductionConfig accepts valid config and enforces strict rules on invalid env vars', () => {
  const valid = validateProductionConfig({
    NODE_ENV: 'production',
    PORT: '8080',
    TRUST_PROXY: '1',
    APP_URL: 'https://briefready.example.com',
    ALLOWED_ORIGINS: 'https://admin.example.com, https://staging.example.com',
    RATE_LIMIT_MAX: '100',
    ANALYZE_RATE_LIMIT_MAX: '20',
    REQUEST_TIMEOUT_MS: '25000',
    SHUTDOWN_TIMEOUT_MS: '8000',
    REQUIRE_SHARED_RATE_LIMIT: 'false',
    REQUIRE_GEMINI_API_KEY: 'true',
    GEMINI_API_KEY: 'test-key-value-12345',
  });
  assert.equal(valid.port, 8080);
  assert.equal(valid.trustProxy, 1);
  assert.equal(valid.requestTimeoutMs, 25000);
  assert.equal(valid.shutdownTimeoutMs, 8000);
  assert.ok(valid.allowedOrigins.has('https://briefready.example.com'));
  assert.ok(valid.allowedOrigins.has('https://admin.example.com'));

  const invalidCases: Array<{ env: NodeJS.ProcessEnv; match: RegExp }> = [
    { env: { PORT: 'abc' }, match: /PORT/ },
    { env: { PORT: '0' }, match: /PORT/ },
    { env: { PORT: '70000' }, match: /PORT/ },
    { env: { RATE_LIMIT_MAX: '-5' }, match: /RATE_LIMIT_MAX/ },
    { env: { ANALYZE_RATE_LIMIT_MAX: '0' }, match: /ANALYZE_RATE_LIMIT_MAX/ },
    { env: { REQUEST_TIMEOUT_MS: '500' }, match: /REQUEST_TIMEOUT_MS/ },
    { env: { SHUTDOWN_TIMEOUT_MS: '100' }, match: /SHUTDOWN_TIMEOUT_MS/ },
    { env: { TRUST_PROXY: 'true' }, match: /TRUST_PROXY/ },
    { env: { TRUST_PROXY: 'invalid' }, match: /TRUST_PROXY/ },
    { env: { APP_URL: 'ftp://example.com' }, match: /APP_URL/ },
    { env: { APP_URL: 'not-a-url' }, match: /APP_URL/ },
    { env: { ALLOWED_ORIGINS: '*' }, match: /wildcard/i },
    { env: { ALLOWED_ORIGINS: 'https://ok.example.com, javascript:alert(1)' }, match: /ALLOWED_ORIGINS/ },
    { env: { REQUIRE_SHARED_RATE_LIMIT: 'yes' }, match: /REQUIRE_SHARED_RATE_LIMIT/ },
    { env: { REQUIRE_SHARED_RATE_LIMIT: 'true' }, match: /REDIS_URL is required/ },
    { env: { REDIS_URL: 'http://example.com:6379' }, match: /redis:\/\// },
    { env: { REDIS_URL: 'not-a-url' }, match: /REDIS_URL/ },
    { env: { REQUIRE_GEMINI_API_KEY: 'maybe' }, match: /REQUIRE_GEMINI_API_KEY/ },
    { env: { REQUIRE_GEMINI_API_KEY: 'true', GEMINI_API_KEY: '   ' }, match: /GEMINI_API_KEY is required/ },
  ];

  for (const testCase of invalidCases) {
    assert.throws(
      () => validateProductionConfig(testCase.env),
      testCase.match,
      `Expected error matching ${testCase.match} for env ${JSON.stringify(testCase.env)}`,
    );
  }
});

test('parseTrustProxy supports hop count, loopback, false, and rejects wildcard true in production', () => {
  assert.equal(parseTrustProxy(undefined, true), 1);
  assert.equal(parseTrustProxy('0', true), false);
  assert.equal(parseTrustProxy('false', true), false);
  assert.equal(parseTrustProxy('loopback', true), 'loopback');
  assert.equal(parseTrustProxy('2', true), 2);
  assert.equal(parseTrustProxy('true', false), 1);
  assert.throws(() => parseTrustProxy('true', true), /not allowed in production/);
  assert.throws(() => parseTrustProxy('99', true), /0-10/);
});

test('GET /health returns minimal 200 payload outside rate limiting and enforces GET/HEAD', async () => {
  await withServer(
    {
      isProduction: true,
      enableCsp: true,
      apiRateLimitMax: 1,
      apiRateLimitWindowMs: 60000,
      apiKey: 'secret-value-should-not-leak',
    },
    async (baseUrl) => {
      // Exhaust /api rate limit first.
      const api1 = await fetch(`${baseUrl}/api/does-not-exist`);
      const api2 = await fetch(`${baseUrl}/api/does-not-exist`);
      assert.equal(api1.status, 404);
      assert.equal(api2.status, 429);

      const healthRes = await fetch(`${baseUrl}/health`);
      assert.equal(healthRes.status, 200);
      assert.equal(healthRes.headers.get('cache-control'), 'no-store');
      assert.equal(healthRes.headers.get('x-powered-by'), null);
      assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
      assert.ok(healthRes.headers.get('strict-transport-security')?.includes('max-age=31536000'));
      assert.deepEqual(await healthRes.json(), { status: 'ok' });

      const headRes = await fetch(`${baseUrl}/health`, { method: 'HEAD' });
      assert.equal(headRes.status, 200);

      const postRes = await fetch(`${baseUrl}/health`, { method: 'POST' });
      assert.equal(postRes.status, 405);
      assert.equal(postRes.headers.get('allow'), 'GET, HEAD');
    },
  );
});

test('GET /ready reflects healthy, unconfigured, missing dist, and shutting-down states without leaking details', async () => {
  const tempDist = createTempDistDir();
  try {
    // 1. Healthy & ready
    await withServer(
      {
        isProduction: true,
        apiKey: 'super-secret-api-key-123',
        distPath: tempDist.dir,
        checkDistInProduction: true,
      },
      async (baseUrl, app) => {
        const readyRes = await fetch(`${baseUrl}/ready`);
        assert.equal(readyRes.status, 200);
        assert.equal(readyRes.headers.get('cache-control'), 'no-store');
        const text = await readyRes.text();
        assert.doesNotMatch(text, /super-secret|GEMINI_API_KEY|dist/i);
        assert.deepEqual(JSON.parse(text), { status: 'ready' });

        // Flip to shutting down -> immediately 503
        app.locals.setShuttingDown(true);
        const drainingRes = await fetch(`${baseUrl}/ready`);
        assert.equal(drainingRes.status, 503);
        assert.deepEqual(await drainingRes.json(), { status: 'not_ready' });

        // /health remains 200 while process is still alive and draining
        const healthRes = await fetch(`${baseUrl}/health`);
        assert.equal(healthRes.status, 200);
        assert.deepEqual(await healthRes.json(), { status: 'ok' });

        // New /api/analyze requests rejected cleanly during shutdown
        const analyzeRes = await fetch(`${baseUrl}/api/analyze`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: VALID_REQUEST_TEXT }),
        });
        assert.equal(analyzeRes.status, 503);
      },
    );

    // 2. Unconfigured API key -> 503
    await withServer(
      {
        isProduction: true,
        apiKey: '',
        distPath: tempDist.dir,
        checkDistInProduction: true,
      },
      async (baseUrl) => {
        const res = await fetch(`${baseUrl}/ready`);
        assert.equal(res.status, 503);
        assert.deepEqual(await res.json(), { status: 'not_ready' });
      },
    );

    // 3. Missing dist/index.html in production -> 503
    await withServer(
      {
        isProduction: true,
        apiKey: 'configured-key',
        distPath: path.join(tempDist.dir, 'nonexistent'),
        checkDistInProduction: true,
      },
      async (baseUrl) => {
        const res = await fetch(`${baseUrl}/ready`);
        assert.equal(res.status, 503);
        assert.deepEqual(await res.json(), { status: 'not_ready' });
      },
    );
  } finally {
    tempDist.cleanup();
  }
});

test('createGracefulShutdown drains in-flight requests and runs cleanup before completing', async () => {
  let started!: () => void;
  const startedPromise = new Promise<void>((resolve) => {
    started = resolve;
  });
  let releaseRequest!: () => void;
  const requestGate = new Promise<void>((resolve) => {
    releaseRequest = resolve;
  });
  let cleanupRan = false;

  await withServer(
    {
      isProduction: true,
      apiKey: 'configured-key',
      analyzeFn: async () => {
        started();
        await requestGate;
        return VALID_BRIEF_JSON;
      },
    },
    async (baseUrl, app, server) => {
      const controller = createGracefulShutdown({
        server,
        setShuttingDown: (value) => app.locals.setShuttingDown(value),
        onDrainTick: (cb) => app.locals.onShutdownDrainTick(cb),
        timeoutMs: 2000,
        onCleanup: [
          async () => {
            cleanupRan = true;
          },
        ],
      });

      const inFlight = fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: VALID_REQUEST_TEXT }),
      });

      await startedPromise;
      const shutdownPromise = controller.shutdown();
      assert.equal(controller.isShuttingDown(), true);
      assert.equal(app.locals.isShuttingDown(), true);

      // Let the active request finish cleanly during drain.
      releaseRequest();
      const response = await inFlight;
      assert.equal(response.status, 200);

      const forced = await shutdownPromise;
      assert.equal(forced, false);
      assert.equal(cleanupRan, true);
    },
  );
});

test('createGracefulShutdown force-closes hung requests after timeout expires', async () => {
  let started!: () => void;
  const startedPromise = new Promise<void>((resolve) => {
    started = resolve;
  });
  let cleanupRan = false;

  await withServer(
    {
      isProduction: true,
      apiKey: 'configured-key',
      requestTimeoutMs: 5000,
      analyzeFn: async () => {
        started();
        await new Promise((resolve) => setTimeout(resolve, 10000));
        return VALID_BRIEF_JSON;
      },
    },
    async (baseUrl, app, server) => {
      const controller = createGracefulShutdown({
        server,
        setShuttingDown: (value) => app.locals.setShuttingDown(value),
        onDrainTick: (cb) => app.locals.onShutdownDrainTick(cb),
        timeoutMs: 80,
        onCleanup: [
          async () => {
            cleanupRan = true;
          },
        ],
      });

      const hungPromise = fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: VALID_REQUEST_TEXT }),
      }).catch(() => null);

      await startedPromise;
      const forced = await controller.shutdown();
      assert.equal(forced, true);
      assert.equal(cleanupRan, true);
      await hungPromise;
    },
  );
});

test('production static serving blocks dotfiles, source maps, and internal files while serving SPA assets', async () => {
  const tempDist = createTempDistDir();
  try {
    assert.equal(isBlockedStaticPath('/.env').blocked, true);
    assert.equal(isBlockedStaticPath('/%2eenv').blocked, true);
    assert.equal(isBlockedStaticPath('/server.ts').blocked, true);
    assert.equal(isBlockedStaticPath('/package.json').blocked, true);
    assert.equal(isBlockedStaticPath('/bun.lock').blocked, true);
    assert.equal(isBlockedStaticPath('/assets/app.js.map').blocked, true);
    assert.equal(isBlockedStaticPath('/node_modules/express/index.js').blocked, true);
    assert.equal(isBlockedStaticPath('/src/App.tsx').blocked, true);
    assert.equal(isBlockedStaticPath('/src/assets/logo.svg').blocked, false);
    assert.equal(isBlockedStaticPath('/assets/app-abc123.js').blocked, false);
    assert.equal(isBlockedStaticPath('/%E0%A4%A').malformed, true);

    await withServer(
      {
        isProduction: true,
        enableCsp: true,
        distPath: tempDist.dir,
        checkDistInProduction: true,
      },
      async (baseUrl) => {
        const blockedPaths = [
          '/.env',
          '/%2eenv',
          '/.git/config',
          '/server.ts',
          '/package.json',
          '/bun.lock',
          '/tsconfig.json',
          '/vite.config.ts',
          '/DEPLOYMENT.md',
          '/assets/app-abc123.js.map',
          '/assets/missing-chunk.js',
          '/node_modules/express/index.js',
        ];
        for (const p of blockedPaths) {
          const res = await fetch(`${baseUrl}${p}`);
          assert.equal(res.status, 404, `Expected 404 for ${p}, got ${res.status}`);
        }

        const jsRes = await fetch(`${baseUrl}/assets/app-abc123.js`);
        assert.equal(jsRes.status, 200);
        assert.match(await jsRes.text(), /console\.log/);

        const srcAssetRes = await fetch(`${baseUrl}/src/assets/logo.svg`);
        assert.equal(srcAssetRes.status, 200);
        assert.match(await srcAssetRes.text(), /<svg>/);

        const spaRes = await fetch(`${baseUrl}/saved`);
        assert.equal(spaRes.status, 200);
        assert.equal(spaRes.headers.get('cache-control'), 'no-cache');
        assert.match(await spaRes.text(), /BriefReady/);
        assert.ok(spaRes.headers.get('content-security-policy')?.includes("script-src 'self'"));
      },
      (app) => mountStaticAssets(app, tempDist.dir),
    );
  } finally {
    tempDist.cleanup();
  }
});
