// Bundles the BriefReady Express app into a single self-contained Vercel function
// at api/index.js (ESM, all dependencies inlined except Node built-ins).
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'api');

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

await build({
  entryPoints: [path.join(root, 'api-src', 'index.ts')],
  outfile: path.join(outDir, 'index.js'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  absWorkingDir: root,
  logLevel: 'info',
  // startServer() lazily imports vite in development only; never used in the function.
  external: ['vite'],
  // Bundled CommonJS dependencies call require() for Node built-ins; provide it in ESM.
  banner: {
    js: "import { createRequire as __brCreateRequire } from 'node:module'; const require = __brCreateRequire(import.meta.url);",
  },
});

console.log('Built api/index.js');
