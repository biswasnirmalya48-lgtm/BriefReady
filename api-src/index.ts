import { createApp } from '../server';

// Source for the Vercel serverless function. scripts/build-api.mjs bundles this
// with server.ts and its dependencies into api/index.js.
const app = createApp({
  isProduction: process.env.NODE_ENV === 'production',
});

export default app;
