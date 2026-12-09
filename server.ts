import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, Type } from '@google/genai';
import {
  normalizeAnalyzedBlueprint,
  validateVideoUploadPayload,
  type RawVideoAnalysis,
} from './src/utils/analysisNormalizer';
import { serializeVideoMd } from './src/utils/videoMdParser';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MODEL_ID = 'gemini-4-hydrogen';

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

function formatApiError(err: unknown): { status: number; message: string } {
  const rawMessage = err instanceof Error ? err.message : String(err);
  if (/API_KEY_INVALID|PERMISSION_DENIED|403|not configured/i.test(rawMessage)) {
    return {
      status: 401,
      message:
        'Gemini API access failed. Check your GEMINI_API_KEY in Settings > Secrets and retry.',
    };
  }
  if (/RESOURCE_EXHAUSTED|429/i.test(rawMessage)) {
    return {
      status: 429,
      message:
        'Gemini API quota limit reached. Try again shortly or switch to a billing-enabled key in Settings > Secrets.',
    };
  }
  return {
    status: 500,
    message: rawMessage || 'Unexpected server error during Gemini request.',
  };
}

const app = express();
app.use(express.json({ limit: '24mb' }));

// POST /api/analyze-video — Reverse-engineer an uploaded short video into a 100%-faithful rea-video VIDEO.md blueprint
app.post('/api/analyze-video', async (req, res) => {
  try {
    const body = req.body ?? {};
    const validationErr = validateVideoUploadPayload(body);
    if (validationErr) {
      res.status(400).json({ error: validationErr });
      return;
    }

    const fileName = typeof body.fileName === 'string' ? body.fileName : 'short_video.mp4';
    const mimeType = body.mimeType as string;
    const base64Data = body.base64Data as string;
    const durationSec = typeof body.durationSec === 'number' ? body.durationSec : undefined;
    const width = typeof body.width === 'number' ? body.width : undefined;
    const height = typeof body.height === 'number' ? body.height : undefined;

    const ai = getGeminiClient();

    const analysisPrompt = [
      'You are rea-video, a forensic video reverse-engineering engine.',
      'Analyze the attached short video frame-by-frame and audio-track-by-audio-track so an AI coding agent (Antigravity, Claude Code, Codex, Cursor) can recreate it with 100% visual, typographic, color, timing, and motion fidelity in Remotion or HyperFrames.',
      durationSec ? `Measured video duration: ${durationSec.toFixed(2)} seconds.` : '',
      width && height ? `Measured pixel resolution: ${width}x${height}.` : '',
      'Requirements:',
      '1. Split the video into contiguous, non-overlapping shot segments covering 0.0s to the end.',
      '2. For each shot, classify shotClass strictly as one of: coded-motion, screen-recording, 3d-render, ai-generated, live-action.',
      '3. Transcribe exact visible on-screen text/headlines/captions for every shot in onScreenText.',
      '4. Extract exact dominant hex colors (#RRGGBB) for backgroundHex, foregroundHex, and accentHex, plus typographyStyle, layoutRhythm, and transitionStyle.',
      '5. Describe cameraMotion, visualPrompt (specific enough for 1:1 code recreation), audioCue, BPM, musicalKey, and active stems (hasVoice, hasMusic, hasSfx).',
      '6. Recommend remotion or hyperframes per shot.',
    ]
      .filter(Boolean)
      .join('\n');

    const response = await ai.models.generateContent({
      model: MODEL_ID,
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
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            summary: { type: Type.STRING },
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
          required: ['title', 'summary', 'aspectRatio', 'sourceFps', 'visualStyle', 'audio', 'shots'],
        },
      },
    });

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      res.status(502).json({ error: 'Gemini returned an empty analysis response.' });
      return;
    }

    const parsed = JSON.parse(rawText) as RawVideoAnalysis;
    const blueprint = normalizeAnalyzedBlueprint(parsed, {
      fileName,
      durationSec,
      width,
      height,
    });
    const videoMd = serializeVideoMd(blueprint);

    res.json({ blueprint, videoMd });
  } catch (err) {
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

// POST /api/try-skill — Execute the compiled SKILL.md inside a live agent runner to produce code + runnable HTML preview
app.post('/api/try-skill', async (req, res) => {
  try {
    const { skillMd, shotSchemaJson, engine, agentRuntime, mode, topicPrompt } = req.body ?? {};

    if (typeof skillMd !== 'string' || skillMd.trim().length < 40 || skillMd.length > 60000) {
      res.status(400).json({ error: 'Invalid or missing SKILL.md content.' });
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

    const response = await ai.models.generateContent({
      model: MODEL_ID,
      contents: runnerPrompt,
      config: {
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
    });

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      res.status(502).json({ error: 'Agent runner returned an empty response.' });
      return;
    }

    const parsed = JSON.parse(rawText);
    res.json({
      summary: String(parsed.summary || 'Skill executed successfully.'),
      fidelityNotes: Array.isArray(parsed.fidelityNotes)
        ? parsed.fidelityNotes.map(String)
        : [],
      executionSteps: Array.isArray(parsed.executionSteps) ? parsed.executionSteps : [],
      codeLanguage: parsed.codeLanguage === 'tsx' ? 'tsx' : 'html',
      generatedCode: String(parsed.generatedCode || ''),
      previewHtml: String(parsed.previewHtml || ''),
    });
  } catch (err) {
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ReaVideo Skills server running at http://localhost:${PORT}`);
  });
}

startServer();
