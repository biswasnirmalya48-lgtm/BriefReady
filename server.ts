import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { BRIEF_RESPONSE_JSON_SCHEMA, validateAndNormalizeBrief } from './src/lib/briefSchema.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const SYSTEM_INSTRUCTION = `You are BriefReady, a careful project-requirements analyst.
Your job is to read a raw pasted project request (chat, email, or note) as a whole and turn it into a structured, evidence-backed brief WITHOUT inventing requirements.

Strict classification rules:
1. "confirmed" — ONLY details explicitly stated in the request (e.g., page count, stated target window, stated feature, explicit request for a quote). The "evidence" field MUST be an exact verbatim substring copied directly from the source text.
2. "unclear" — Words present in the request that are vague, subjective, or ambiguous (e.g., "modern", "quickly", "flexible budget", "clean", "simple", "soon", "premium"). The "evidence" field MUST be an exact verbatim substring copied directly from the source text.
3. "missing" — Important project elements NOT mentioned at all in the request (e.g., exact deadline, page list/features, target audience, budget range, content/copy ownership, branding/assets, hosting & post-launch maintenance, definition of done, integrations). The "evidence" field MUST be null.

Additional rules:
- Never guess or fabricate scope that the client did not state.
- For deliverables: only list outputs explicitly requested ("confirmed") or clearly implicated items that must be confirmed with the client ("to_confirm").
- For questions: write clear, direct, polite client-ready questions that resolve every important unclear and missing item, ordered by priority ("high" for scope/deadline/budget blockers, "medium" for design/content, "low" for hosting/maintenance/nice-to-haves).
- Keep titles, notes, and summaries concise, plain, and practical.`;

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    return null;
  }
  return new GoogleGenAI({
    apiKey: apiKey.trim(),
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
      timeout: 25000,
    },
  });
}

async function analyzeWithRetry(
  ai: GoogleGenAI,
  requestText: string,
): Promise<string> {
  const maxAttempts = 2;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        system_instruction: SYSTEM_INSTRUCTION,
        input: `Analyze this pasted project request and return the structured JSON brief:\n\n"""\n${requestText}\n"""`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: BRIEF_RESPONSE_JSON_SCHEMA,
        },
        generation_config: {
          thinking_level: 'minimal',
        },
      });

      const output = interaction.output_text?.trim();
      if (!output) {
        throw new Error('The model returned an empty response.');
      }
      return output;
    } catch (error) {
      lastError = error;
      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 450 * attempt));
      }
    }
  }

  throw lastError;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '128kb' }));

  app.post('/api/analyze', async (req, res) => {
    const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!rawText) {
      res.status(400).json({ error: 'Please paste a project request before analyzing.' });
      return;
    }
    if (rawText.length < 10) {
      res.status(400).json({ error: 'Please provide at least a short sentence describing the project request.' });
      return;
    }
    if (rawText.length > 20000) {
      res.status(400).json({ error: 'Project request is too long. Please keep it under 20,000 characters.' });
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'The AI analysis service is not configured yet. Please check your GEMINI_API_KEY secret in Settings > Secrets.',
      });
      return;
    }

    try {
      const jsonText = await analyzeWithRetry(ai, rawText);
      let parsed: unknown;
      try {
        parsed = JSON.parse(jsonText);
      } catch {
        res.status(502).json({
          error: 'Could not parse structured JSON from the AI response. Please try analyzing again.',
        });
        return;
      }

      const validation = validateAndNormalizeBrief(parsed, rawText);
      if (!validation.ok) {
        res.status(502).json({ error: validation.error });
        return;
      }

      res.json({ brief: validation.brief });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unexpected error while analyzing the request.';
      const statusCode =
        message.includes('429') || message.includes('RESOURCE_EXHAUSTED')
          ? 429
          : message.includes('403') || message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID')
            ? 502
            : 500;
      const userMessage =
        statusCode === 429
          ? 'Rate limit reached while calling the Gemini API. Please wait a moment and try again.'
          : statusCode === 502
            ? 'Gemini API rejected the request. Please verify the API key in Settings > Secrets.'
            : `Analysis failed: ${message}`;
      res.status(statusCode).json({ error: userMessage });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BriefReady server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start BriefReady server:', err);
  process.exit(1);
});
