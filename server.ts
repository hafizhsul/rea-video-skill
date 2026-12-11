import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  ALLOWED_VIDEO_MIME_TYPES,
  MAX_VIDEO_BYTES,
  normalizeAnalyzedBlueprint,
  validateVideoUploadPayload,
  type RawVideoAnalysis,
} from './src/utils/analysisNormalizer';
import {
  formatGeminiApiError,
  isTransientModelError,
  parseJsonObjectSafely,
  resolveModelCandidates,
} from './src/utils/modelRouter';
import { serializeVideoMd } from './src/utils/videoMdParser';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function generateContentWithFallback(
  ai: GoogleGenAI,
  candidates: string[],
  buildParams: (model: string) => Parameters<GoogleGenAI['models']['generateContent']>[0]
) {
  const attempted: string[] = [];
  let lastError: unknown = null;

  for (let i = 0; i < candidates.length; i += 1) {
    const model = candidates[i];
    const maxAttemptsForModel = candidates.length === 1 ? 2 : 1;

    for (let attempt = 0; attempt < maxAttemptsForModel; attempt += 1) {
      if (!attempted.includes(model)) {
        attempted.push(model);
      }
      try {
        const response = await ai.models.generateContent(buildParams(model));
        return { response, modelUsed: model, attempted };
      } catch (err) {
        lastError = err;
        const transient = isTransientModelError(err);
        if (!transient) {
          throw Object.assign(err instanceof Error ? err : new Error(String(err)), {
            attemptedModels: attempted,
          });
        }
        const hasMoreTries = attempt + 1 < maxAttemptsForModel || i + 1 < candidates.length;
        if (hasMoreTries) {
          await sleep(800 * (attempt + 1));
        }
      }
    }
  }

  // Final quick retry on the primary candidate if all models hit transient 503 spikes
  if (candidates.length > 1 && isTransientModelError(lastError)) {
    await sleep(1200);
    const primary = candidates[0];
    try {
      const response = await ai.models.generateContent(buildParams(primary));
      return { response, modelUsed: primary, attempted };
    } catch (err) {
      lastError = err;
    }
  }

  throw Object.assign(
    lastError instanceof Error ? lastError : new Error(String(lastError ?? 'Gemini call failed')),
    { attemptedModels: attempted }
  );
}

const app = express();
app.use(express.json({ limit: '30mb' }));

const rawVideoParser = express.raw({
  type: ['video/mp4', 'video/webm', 'video/quicktime', 'application/octet-stream'],
  limit: '20mb',
});

// POST /api/analyze-video — Reverse-engineer an uploaded short video (raw binary or JSON base64) into a rea-video VIDEO.md blueprint
app.post('/api/analyze-video', rawVideoParser, async (req, res) => {
  try {
    let fileName = 'short_video.mp4';
    let mimeType = '';
    let base64Data = '';
    let durationSec: number | undefined;
    let width: number | undefined;
    let height: number | undefined;
    let requestedModel: unknown;
    let customModel: unknown;

    if (Buffer.isBuffer(req.body)) {
      const contentTypeHeader = String(req.headers['content-type'] || '')
        .split(';')[0]
        .trim()
        .toLowerCase();
      const explicitMime = String(req.headers['x-video-mime'] || '').trim().toLowerCase();
      mimeType = ALLOWED_VIDEO_MIME_TYPES.has(explicitMime) ? explicitMime : contentTypeHeader;

      if (!ALLOWED_VIDEO_MIME_TYPES.has(mimeType)) {
        res.status(400).json({
          error: 'Unsupported video format. Please upload an MP4, WebM, or MOV short clip.',
        });
        return;
      }
      if (req.body.length === 0) {
        res.status(400).json({ error: 'Missing or empty video payload.' });
        return;
      }
      if (req.body.length > MAX_VIDEO_BYTES) {
        res.status(413).json({
          error: 'Video exceeds the 15 MB browser analysis limit. Trim or compress the clip first.',
        });
        return;
      }

      const rawName = String(req.headers['x-file-name'] || 'short_video.mp4');
      try {
        fileName = decodeURIComponent(rawName).slice(0, 180) || 'short_video.mp4';
      } catch {
        fileName = rawName.slice(0, 180) || 'short_video.mp4';
      }

      const parsedDuration = Number(req.headers['x-video-duration']);
      const parsedWidth = Number(req.headers['x-video-width']);
      const parsedHeight = Number(req.headers['x-video-height']);
      durationSec = Number.isFinite(parsedDuration) && parsedDuration > 0 ? parsedDuration : undefined;
      width = Number.isFinite(parsedWidth) && parsedWidth > 0 ? parsedWidth : undefined;
      height = Number.isFinite(parsedHeight) && parsedHeight > 0 ? parsedHeight : undefined;
      requestedModel = req.headers['x-model-choice'];
      customModel = req.headers['x-custom-model'];
      base64Data = req.body.toString('base64');
    } else {
      const body = req.body ?? {};
      const validationErr = validateVideoUploadPayload(body);
      if (validationErr) {
        res.status(400).json({ error: validationErr });
        return;
      }

      fileName = typeof body.fileName === 'string' ? body.fileName : 'short_video.mp4';
      mimeType = body.mimeType as string;
      base64Data = body.base64Data as string;
      durationSec = typeof body.durationSec === 'number' ? body.durationSec : undefined;
      width = typeof body.width === 'number' ? body.width : undefined;
      height = typeof body.height === 'number' ? body.height : undefined;
      requestedModel = body.model;
      customModel = body.customModel;
    }

    const { candidates, error: modelErr } = resolveModelCandidates(requestedModel, customModel);
    if (modelErr || candidates.length === 0) {
      res.status(400).json({ error: modelErr || 'Invalid model selection.' });
      return;
    }

    const ai = getGeminiClient();

    const analysisPrompt = [
      'You are JuneYaooo/rea-video, an open-source forensic video reverse-engineering engine that emits layered VIDEO.md breakdowns.',
      'Analyze the attached short video frame-by-frame and audio-track-by-audio-track so an AI coding agent (Antigravity, Claude Code, Codex, Cursor) can inspect how every shot was made and remake it with 100% fidelity in Remotion or HyperFrames.',
      durationSec ? `Measured video duration: ${durationSec.toFixed(2)} seconds.` : '',
      width && height ? `Measured pixel resolution: ${width}x${height}.` : '',
      'Strict rea-video Rules:',
      '1. Split the video into contiguous, non-overlapping shot segments covering 0.0s to the end. Never merge distinct shots.',
      '2. For each shot, classify shotClass strictly as one of: coded-motion, screen-recording, 3d-render, ai-generated, live-action. Provide confidence (0.0-1.0), concrete visual evidence (e.g., frame cadence, vector crispness, UI HUD, texture drift), transitionType (hard_cut, dissolve, fade, slide, zoom, whip, flash), and needsReview (true if uncertain).',
      '3. Provide a crisp one-line verdict summarizing production mix %, caption style, and audio beat sync; list castAndScenes, realAssetsNeeded (real screen captures, product photos, or live clips the user must supply—never label them AI), and any uncertainPoints.',
      '4. Transcribe exact visible on-screen text/headlines/captions for every shot in onScreenText.',
      '5. Extract exact dominant hex colors (#RRGGBB) for backgroundHex, foregroundHex, and accentHex, plus typographyStyle, layoutRhythm, and transitionStyle.',
      '6. Describe cameraMotion, visualPrompt (specific enough for 1:1 code or prompt recreation), audioCue, BPM, musicalKey, active stems (hasVoice, hasMusic, hasSfx), and recommendedEngine (remotion or hyperframes).',
    ]
      .filter(Boolean)
      .join('\n');

    const { response, modelUsed } = await generateContentWithFallback(ai, candidates, (model) => ({
      model,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType,
              data: base64Data,
            },
          },
          { text: analysisPrompt },
        ],
      },
      config: {
        ...(model === 'gemini-4-hydrogen'
          ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
          : {}),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            summary: { type: Type.STRING },
            verdict: { type: Type.STRING },
            castAndScenes: { type: Type.STRING },
            realAssetsNeeded: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            uncertainPoints: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            aspectRatio: { type: Type.STRING },
            sourceFps: { type: Type.NUMBER },
            visualStyle: {
              type: Type.OBJECT,
              properties: {
                backgroundHex: { type: Type.STRING },
                foregroundHex: { type: Type.STRING },
                accentHex: { type: Type.STRING },
                typographyStyle: { type: Type.STRING },
                layoutRhythm: { type: Type.STRING },
                transitionStyle: { type: Type.STRING },
              },
              required: [
                'backgroundHex',
                'foregroundHex',
                'accentHex',
                'typographyStyle',
                'layoutRhythm',
                'transitionStyle',
              ],
            },
            audio: {
              type: Type.OBJECT,
              properties: {
                bpm: { type: Type.NUMBER },
                musicalKey: { type: Type.STRING },
                voiceStyle: { type: Type.STRING },
                musicBed: { type: Type.STRING },
                sfxNotes: { type: Type.STRING },
              },
              required: ['bpm', 'musicalKey', 'voiceStyle', 'musicBed', 'sfxNotes'],
            },
            shots: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  startSec: { type: Type.NUMBER },
                  endSec: { type: Type.NUMBER },
                  shotClass: { type: Type.STRING },
                  confidence: { type: Type.NUMBER },
                  evidence: { type: Type.STRING },
                  transitionType: { type: Type.STRING },
                  needsReview: { type: Type.BOOLEAN },
                  cadenceFps: { type: Type.NUMBER },
                  cameraMotion: { type: Type.STRING },
                  onScreenText: { type: Type.STRING },
                  visualPrompt: { type: Type.STRING },
                  audioCue: { type: Type.STRING },
                  hasVoice: { type: Type.BOOLEAN },
                  hasMusic: { type: Type.BOOLEAN },
                  hasSfx: { type: Type.BOOLEAN },
                  recommendedEngine: { type: Type.STRING },
                },
                required: [
                  'title',
                  'startSec',
                  'endSec',
                  'shotClass',
                  'confidence',
                  'evidence',
                  'transitionType',
                  'needsReview',
                  'cadenceFps',
                  'cameraMotion',
                  'onScreenText',
                  'visualPrompt',
                  'audioCue',
                  'hasVoice',
                  'hasMusic',
                  'hasSfx',
                  'recommendedEngine',
                ],
              },
            },
          },
          required: ['title', 'summary', 'verdict', 'aspectRatio', 'sourceFps', 'visualStyle', 'audio', 'shots'],
        },
      },
    }));

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      res.status(502).json({ error: 'Gemini returned an empty analysis response.' });
      return;
    }

    const parsed = parseJsonObjectSafely<RawVideoAnalysis>(rawText);
    const blueprint = normalizeAnalyzedBlueprint(parsed, {
      fileName,
      durationSec,
      width,
      height,
    });
    const videoMd = serializeVideoMd(blueprint);

    res.json({ blueprint, videoMd, modelUsed });
  } catch (err) {
    const attemptedModels =
      err && typeof err === 'object' && 'attemptedModels' in err && Array.isArray(err.attemptedModels)
        ? (err.attemptedModels as string[])
        : [];
    const { status, message, retryable } = formatGeminiApiError(err, attemptedModels);
    res.status(status).json({ error: message, retryable });
  }
});

// POST /api/try-skill — Execute the compiled SKILL.md inside a live agent runner to produce code + runnable HTML preview
app.post('/api/try-skill', async (req, res) => {
  try {
    const { skillMd, shotSchemaJson, engine, agentRuntime, mode, topicPrompt, model, customModel } =
      req.body ?? {};

    if (typeof skillMd !== 'string' || skillMd.trim().length < 40 || skillMd.length > 60000) {
      res.status(400).json({ error: 'Invalid or missing SKILL.md content.' });
      return;
    }
    const { candidates, error: modelErr } = resolveModelCandidates(model, customModel);
    if (modelErr || candidates.length === 0) {
      res.status(400).json({ error: modelErr || 'Invalid model selection.' });
      return;
    }

    const safeEngine =
      engine === 'remotion' || engine === 'hyperframes' || engine === 'hybrid'
        ? engine
        : 'hyperframes';
    const safeRuntime =
      typeof agentRuntime === 'string' && agentRuntime.trim() ? agentRuntime.trim() : 'antigravity';
    const safeMode = mode === 'remake' ? 'remake' : 'exact';
    const safeTopic =
      typeof topicPrompt === 'string' ? topicPrompt.trim().slice(0, 2000) : '';

    if (safeMode === 'remake' && safeTopic.length < 5) {
      res.status(400).json({
        error: 'Describe the new topic or product you want to remake using this skill.',
      });
      return;
    }

    const ai = getGeminiClient();

    const taskDirective =
      safeMode === 'exact'
        ? 'Recreate the original analyzed video with 100% exact fidelity: keep every shot timing, color token, typography style, layout geometry, motion curve, and on-screen copy faithful to SKILL.md and shot-schema.json.'
        : `Apply the exact visual style, color palette, typography, shot durations, and motion choreography from SKILL.md to this new brief: "${safeTopic}". Keep the shot count and timing rhythm 100% identical while adapting copy and visual graphics to the new brief.`;

    const runnerPrompt = [
      `You are executing an installed video-generation skill inside the ${safeRuntime} coding agent.`,
      'Follow the SKILL.md specification strictly.',
      taskDirective,
      '',
      'Return JSON with:',
      '- summary: concise 1-2 sentence explanation of what you generated.',
      '- fidelityNotes: array of 3-5 concrete checks verifying timing, palette, typography, and motion match SKILL.md.',
      '- executionSteps: array of 4 tool-call steps showing how the agent read SKILL.md, parsed shot-schema.json, authored the scene code, and verified the output.',
      `- codeLanguage: "${safeEngine === 'remotion' ? 'tsx' : 'html'}"`,
      `- generatedCode: complete, clean ${safeEngine === 'remotion' ? 'Remotion React/TypeScript TSX composition' : 'HyperFrames standalone HTML/CSS/JS scene with data-start and data-duration'}.`,
      '- previewHtml: a complete, self-contained HTML5 document (pure HTML + CSS + vanilla JS requestAnimationFrame/Web Animations, ZERO external CDN script dependencies so it plays reliably offline in a sandboxed iframe) that plays the entire multi-shot animated video smoothly on loop inside a responsive viewport, including a sleek bottom progress bar and subtle shot indicator so the user can visually watch the recreated video immediately.',
      '',
      '=== SKILL.md ===',
      skillMd,
      '',
      '=== references/shot-schema.json ===',
      typeof shotSchemaJson === 'string' ? shotSchemaJson.slice(0, 20000) : '{}',
    ].join('\n');

    const { response, modelUsed } = await generateContentWithFallback(ai, candidates, (targetModel) => ({
      model: targetModel,
      contents: runnerPrompt,
      config: {
        ...(targetModel === 'gemini-4-hydrogen'
          ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
          : {}),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
            fidelityNotes: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            executionSteps: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  step: { type: Type.INTEGER },
                  tool: { type: Type.STRING },
                  action: { type: Type.STRING },
                  result: { type: Type.STRING },
                },
                required: ['step', 'tool', 'action', 'result'],
              },
            },
            codeLanguage: { type: Type.STRING },
            generatedCode: { type: Type.STRING },
            previewHtml: { type: Type.STRING },
          },
          required: [
            'summary',
            'fidelityNotes',
            'executionSteps',
            'codeLanguage',
            'generatedCode',
            'previewHtml',
          ],
        },
      },
    }));

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      res.status(502).json({ error: 'Agent runner returned an empty response.' });
      return;
    }

    const parsed = parseJsonObjectSafely<Record<string, unknown>>(rawText);
    res.json({
      summary: String(parsed.summary || 'Skill executed successfully.'),
      fidelityNotes: Array.isArray(parsed.fidelityNotes)
        ? parsed.fidelityNotes.map(String)
        : [],
      executionSteps: Array.isArray(parsed.executionSteps) ? parsed.executionSteps : [],
      codeLanguage: parsed.codeLanguage === 'tsx' ? 'tsx' : 'html',
      generatedCode: String(parsed.generatedCode || ''),
      previewHtml: String(parsed.previewHtml || ''),
      modelUsed,
    });
  } catch (err) {
    const attemptedModels =
      err && typeof err === 'object' && 'attemptedModels' in err && Array.isArray(err.attemptedModels)
        ? (err.attemptedModels as string[])
        : [];
    const { status, message, retryable } = formatGeminiApiError(err, attemptedModels);
    res.status(status).json({ error: message, retryable });
  }
});

// Ensure /api/* routes always respond with JSON (never Express HTML error pages)
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API route not found.' });
});

app.use(
  '/api',
  (
    err: { status?: number; statusCode?: number; type?: string; message?: string },
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    const status = err?.status || err?.statusCode || (err?.type === 'entity.too.large' ? 413 : 500);
    const message =
      status === 413
        ? 'Video file exceeds the 15 MB upload limit. Trim or compress the clip and retry.'
        : err?.message || 'Unexpected API error.';
    res.status(status).json({ error: message, retryable: status >= 500 });
  }
);

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const disableHmr = process.env.DISABLE_HMR === 'true';
  const httpServer = http.createServer(app);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : { server: httpServer },
        ws: disableHmr ? false : { server: httpServer },
      },
      appType: 'spa',
    });

    if (disableHmr) {
      app.get('/@vite/client', async (_req, res, next) => {
        try {
          const result = await vite.transformRequest('/@vite/client');
          if (!result?.code) {
            next();
            return;
          }
          const patched = result.code.replace(
            /transport\.connect\([^;]*\);/g,
            '/* HMR WebSocket disabled via DISABLE_HMR=true */'
          );
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.send(patched);
        } catch (err) {
          next(err);
        }
      });
    }

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`ReaVideo Skills server running at http://localhost:${PORT}`);
  });
}

startServer();
