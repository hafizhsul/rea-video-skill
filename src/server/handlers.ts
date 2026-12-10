import { GoogleGenAI, Type } from '@google/genai';
import {
  normalizeAnalyzedBlueprint,
  validateVideoUploadPayload,
  type RawVideoAnalysis,
} from '../utils/analysisNormalizer';
import { serializeVideoMd } from '../utils/videoMdParser';

export const MODEL_ID = 'gemini-4-hydrogen';

export class ApiHttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiHttpError';
    this.status = status;
  }
}

export function getGeminiClient(): GoogleGenAI {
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

export function formatApiError(err: unknown): { status: number; message: string } {
  if (err instanceof ApiHttpError) {
    return { status: err.status, message: err.message };
  }
  const rawMessage = err instanceof Error ? err.message : String(err);
  if (/API_KEY_INVALID|PERMISSION_DENIED|403|not configured/i.test(rawMessage)) {
    return {
      status: 401,
      message:
        'Gemini API access failed. Check your GEMINI_API_KEY in environment settings and retry.',
    };
  }
  if (/RESOURCE_EXHAUSTED|429/i.test(rawMessage)) {
    return {
      status: 429,
      message:
        'Gemini API quota limit reached. Try again shortly or switch to a billing-enabled key.',
    };
  }
  return {
    status: 500,
    message: rawMessage || 'Unexpected server error during Gemini request.',
  };
}

export async function analyzeVideoFromBody(body: Record<string, unknown>) {
  const validationErr = validateVideoUploadPayload(body);
  if (validationErr) {
    throw new ApiHttpError(400, validationErr);
  }

  const fileName = typeof body.fileName === 'string' ? body.fileName : 'short_video.mp4';
  const mimeType = body.mimeType as string;
  const base64Data = body.base64Data as string;
  const durationSec = typeof body.durationSec === 'number' ? body.durationSec : undefined;
  const width = typeof body.width === 'number' ? body.width : undefined;
  const height = typeof body.height === 'number' ? body.height : undefined;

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
        required: [
          'title',
          'summary',
          'verdict',
          'aspectRatio',
          'sourceFps',
          'visualStyle',
          'audio',
          'shots',
        ],
      },
    },
  });

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new ApiHttpError(502, 'Gemini returned an empty analysis response.');
  }

  const parsed = JSON.parse(rawText) as RawVideoAnalysis;
  const blueprint = normalizeAnalyzedBlueprint(parsed, {
    fileName,
    durationSec,
    width,
    height,
  });
  const videoMd = serializeVideoMd(blueprint);

  return { blueprint, videoMd };
}

export async function trySkillFromBody(body: Record<string, unknown>) {
  const { skillMd, shotSchemaJson, engine, agentRuntime, mode, topicPrompt } = body;

  if (typeof skillMd !== 'string' || skillMd.trim().length < 40 || skillMd.length > 60000) {
    throw new ApiHttpError(400, 'Invalid or missing SKILL.md content.');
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
    throw new ApiHttpError(
      400,
      'Describe the new topic or product you want to remake using this skill.'
    );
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
    throw new ApiHttpError(502, 'Agent runner returned an empty response.');
  }

  const parsed = JSON.parse(rawText);
  return {
    summary: String(parsed.summary || 'Skill executed successfully.'),
    fidelityNotes: Array.isArray(parsed.fidelityNotes) ? parsed.fidelityNotes.map(String) : [],
    executionSteps: Array.isArray(parsed.executionSteps) ? parsed.executionSteps : [],
    codeLanguage: parsed.codeLanguage === 'tsx' ? 'tsx' : 'html',
    generatedCode: String(parsed.generatedCode || ''),
    previewHtml: String(parsed.previewHtml || ''),
  };
}
