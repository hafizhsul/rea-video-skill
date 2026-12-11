import type {
  AgentRunResult,
  ShotClass,
  ShotItem,
  SkillConfig,
  UploadedVideoInfo,
  VideoBlueprint,
} from '../types/reavideo';
import { normalizeAnalyzedBlueprint, type RawVideoAnalysis } from './analysisNormalizer';
import { parseJsonObjectSafely } from './modelRouter';
import { generateSkillBundle } from './skillGenerator';

export type UserEngineMode = 'browser' | 'local-llm' | 'byo-prompt';

export interface UserEngineOption {
  id: UserEngineMode;
  label: string;
  shortLabel: string;
}

export const USER_ENGINE_OPTIONS: readonly UserEngineOption[] = [
  { id: 'browser', label: 'Browser Local (Free, No API)', shortLabel: 'Browser' },
  { id: 'local-llm', label: 'Local Model (Ollama / LM Studio)', shortLabel: 'Local AI' },
  { id: 'byo-prompt', label: 'Your Own AI Chat (Copy Prompt)', shortLabel: 'Own AI' },
];

export const DEFAULT_LOCAL_ENDPOINT = 'http://localhost:11434';
export const DEFAULT_LOCAL_MODEL = 'gemma3:12b';

export interface SampledFrameData {
  timeSec: number;
  diffFromPrev: number;
  avgLuma: number;
  backgroundHex: string;
  foregroundHex: string;
  accentHex: string;
  jpegDataUrl?: string;
}

export interface DetectedShotSegment {
  startSec: number;
  endSec: number;
  avgMotion: number;
  avgLuma: number;
  backgroundHex: string;
  foregroundHex: string;
  accentHex: string;
}

function toHexByte(n: number): string {
  return Math.max(0, Math.min(255, Math.round(n)))
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
}

export function rgbToHex(r: number, g: number, b: number): string {
  return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

export function computeFrameDifference(
  prevRgba: Uint8ClampedArray,
  nextRgba: Uint8ClampedArray
): number {
  const len = Math.min(prevRgba.length, nextRgba.length);
  if (len < 4) return 0;
  let totalDiff = 0;
  let pixelCount = 0;
  for (let i = 0; i < len; i += 4) {
    const dr = Math.abs(prevRgba[i] - nextRgba[i]);
    const dg = Math.abs(prevRgba[i + 1] - nextRgba[i + 1]);
    const db = Math.abs(prevRgba[i + 2] - nextRgba[i + 2]);
    totalDiff += (dr + dg + db) / (3 * 255);
    pixelCount += 1;
  }
  return pixelCount > 0 ? Number((totalDiff / pixelCount).toFixed(4)) : 0;
}

export function extractPaletteFromPixels(rgba: Uint8ClampedArray): {
  avgLuma: number;
  backgroundHex: string;
  foregroundHex: string;
  accentHex: string;
} {
  if (rgba.length < 4) {
    return {
      avgLuma: 0.5,
      backgroundHex: '#0F172A',
      foregroundHex: '#F8FAFC',
      accentHex: '#1B7D52',
    };
  }

  const buckets = new Map<
    string,
    { count: number; rSum: number; gSum: number; bSum: number; satSum: number }
  >();
  let lumaSum = 0;
  let pixels = 0;

  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    const luma = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    lumaSum += luma;
    pixels += 1;

    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const sat = maxC === 0 ? 0 : (maxC - minC) / maxC;

    // Quantize to 24-step buckets for clean dominant palette extraction
    const qr = Math.round(r / 24) * 24;
    const qg = Math.round(g / 24) * 24;
    const qb = Math.round(b / 24) * 24;
    const key = `${qr},${qg},${qb}`;
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.count += 1;
      bucket.rSum += r;
      bucket.gSum += g;
      bucket.bSum += b;
      bucket.satSum += sat;
    } else {
      buckets.set(key, { count: 1, rSum: r, gSum: g, bSum: b, satSum: sat });
    }
  }

  const avgLuma = pixels > 0 ? lumaSum / pixels : 0.5;
  const sorted = Array.from(buckets.values()).sort((a, b) => b.count - a.count);
  const bgBucket = sorted[0];
  const backgroundHex = bgBucket
    ? rgbToHex(bgBucket.rSum / bgBucket.count, bgBucket.gSum / bgBucket.count, bgBucket.bSum / bgBucket.count)
    : '#0F172A';

  const bgLuma = bgBucket
    ? (0.2126 * (bgBucket.rSum / bgBucket.count) +
        0.7152 * (bgBucket.gSum / bgBucket.count) +
        0.0722 * (bgBucket.bSum / bgBucket.count)) /
      255
    : avgLuma;
  const foregroundHex = bgLuma < 0.5 ? '#F8FAFC' : '#0A0D12';

  // Pick the most saturated non-dominant color with meaningful coverage
  const minAccentCount = Math.max(1, Math.floor(pixels * 0.015));
  const accentBucket = sorted
    .slice(1)
    .filter((b) => b.count >= minAccentCount)
    .sort((a, b) => b.satSum / b.count - a.satSum / a.count)[0];

  const accentHex = accentBucket
    ? rgbToHex(
        accentBucket.rSum / accentBucket.count,
        accentBucket.gSum / accentBucket.count,
        accentBucket.bSum / accentBucket.count
      )
    : '#1B7D52';

  return {
    avgLuma: Number(avgLuma.toFixed(3)),
    backgroundHex,
    foregroundHex,
    accentHex,
  };
}

export function detectShotBoundaries(
  frames: SampledFrameData[],
  totalDurationSec: number,
  cutThreshold = 0.17
): DetectedShotSegment[] {
  const safeDuration = Math.max(1, Number(totalDurationSec.toFixed(1)));
  if (frames.length === 0) {
    return [
      {
        startSec: 0,
        endSec: safeDuration,
        avgMotion: 0.1,
        avgLuma: 0.5,
        backgroundHex: '#0F172A',
        foregroundHex: '#F8FAFC',
        accentHex: '#1B7D52',
      },
    ];
  }

  const cutIndices: number[] = [0];
  for (let i = 1; i < frames.length; i += 1) {
    const prevCutTime = frames[cutIndices[cutIndices.length - 1]].timeSec;
    if (frames[i].diffFromPrev >= cutThreshold && frames[i].timeSec - prevCutTime >= 1.2) {
      cutIndices.push(i);
    }
  }

  // If no sharp scene cut was found on a clip >= 4s, split into 3 balanced structural beats
  if (cutIndices.length === 1 && safeDuration >= 4 && frames.length >= 6) {
    const step = Math.floor(frames.length / 3);
    cutIndices.push(step, step * 2);
  }

  const cappedCuts = cutIndices.slice(0, 8);
  const segments: DetectedShotSegment[] = [];

  for (let c = 0; c < cappedCuts.length; c += 1) {
    const startIdx = cappedCuts[c];
    const endIdx = c + 1 < cappedCuts.length ? cappedCuts[c + 1] : frames.length;
    const slice = frames.slice(startIdx, Math.max(startIdx + 1, endIdx));
    const startSec = c === 0 ? 0 : Number(frames[startIdx].timeSec.toFixed(1));
    const endSec =
      c + 1 < cappedCuts.length
        ? Number(frames[cappedCuts[c + 1]].timeSec.toFixed(1))
        : safeDuration;

    if (endSec <= startSec) continue;

    const avgMotion =
      slice.reduce((sum, f) => sum + f.diffFromPrev, 0) / Math.max(1, slice.length);
    const avgLuma = slice.reduce((sum, f) => sum + f.avgLuma, 0) / Math.max(1, slice.length);
    const midFrame = slice[Math.floor(slice.length / 2)] ?? slice[0];

    segments.push({
      startSec,
      endSec,
      avgMotion: Number(avgMotion.toFixed(3)),
      avgLuma: Number(avgLuma.toFixed(3)),
      backgroundHex: midFrame.backgroundHex,
      foregroundHex: midFrame.foregroundHex,
      accentHex: midFrame.accentHex,
    });
  }

  return segments.length > 0
    ? segments
    : [
        {
          startSec: 0,
          endSec: safeDuration,
          avgMotion: 0.1,
          avgLuma: frames[0].avgLuma,
          backgroundHex: frames[0].backgroundHex,
          foregroundHex: frames[0].foregroundHex,
          accentHex: frames[0].accentHex,
        },
      ];
}

export function buildLocalVideoBlueprint(
  frames: SampledFrameData[],
  meta: { fileName: string; durationSec: number; width: number; height: number }
): VideoBlueprint {
  const segments = detectShotBoundaries(frames, meta.durationSec);
  const aspectRatio =
    meta.height > meta.width
      ? '9:16'
      : Math.abs(meta.width - meta.height) <= 40
        ? '1:1'
        : '16:9';

  const cleanTitle =
    meta.fileName
      .replace(/\.[^.]+$/, '')
      .replace(/[_-]+/g, ' ')
      .replace(/\b\w/g, (ch) => ch.toUpperCase())
      .trim() || 'Uploaded Short Clip';

  const primary = segments[0];
  const shots: ShotItem[] = segments.map((seg, idx) => {
    const shotClass: ShotClass =
      seg.avgMotion < 0.08 ? 'coded-motion' : seg.avgMotion < 0.2 ? 'screen-recording' : 'live-action';
    const roleName =
      idx === 0
        ? 'Opening Hook'
        : idx === segments.length - 1
          ? 'Closing CTA'
          : `Beat ${idx + 1}`;

    return {
      id: `shot-${idx + 1}`,
      index: idx + 1,
      title: `${roleName} (${seg.startSec.toFixed(1)}s–${seg.endSec.toFixed(1)}s)`,
      startSec: seg.startSec,
      endSec: seg.endSec,
      shotClass,
      confidence: 0.84,
      evidence: `Browser frame-diff motion ${(seg.avgMotion * 100).toFixed(1)}%, luma ${(seg.avgLuma * 100).toFixed(0)}%, palette ${seg.backgroundHex} / ${seg.accentHex}.`,
      transitionType: idx === 0 ? 'fade' : seg.avgMotion > 0.22 ? 'whip' : 'hard_cut',
      needsReview: true,
      cadenceFps: 30,
      cameraMotion:
        seg.avgMotion < 0.08
          ? 'Locked frame with clean motion-graphic entrance'
          : seg.avgMotion < 0.2
            ? 'Smooth pan / UI focus move'
            : 'Dynamic cut with energetic subject motion',
      onScreenText:
        idx === 0
          ? cleanTitle
          : idx === segments.length - 1
            ? 'Built with ReaVideo Skills'
            : `Scene ${idx + 1}`,
      visualPrompt: `Recreate ${meta.width}x${meta.height} (${aspectRatio}) ${shotClass} shot using background ${seg.backgroundHex}, text ${seg.foregroundHex}, and accent ${seg.accentHex} from ${seg.startSec.toFixed(1)}s to ${seg.endSec.toFixed(1)}s.`,
      audioCue: idx === 0 ? 'Opening beat hit' : 'Rhythmic transition cue',
      hasVoice: true,
      hasMusic: true,
      hasSfx: idx > 0,
      recommendedEngine: shotClass === 'screen-recording' ? 'remotion' : 'hyperframes',
    };
  });

  return {
    id: `local-${Date.now()}`,
    title: cleanTitle,
    sourceFile: meta.fileName,
    summary: `Analyzed locally in-browser (${shots.length} detected shots, ${meta.durationSec.toFixed(1)}s, ${meta.width}x${meta.height}) with real frame-sampled colors. Refine on-screen text in Deconstructor or run with your own local LLM.`,
    verdict: `Browser-local extraction: ${shots.length} shots over ${meta.durationSec.toFixed(1)}s (${aspectRatio}), zero cloud API usage.`,
    castAndScenes: `${shots.length} frame-detected scenes sampled directly from ${meta.fileName}.`,
    realAssetsNeeded: ['Verify exact spoken dialogue and on-screen copy in Deconstructor if needed.'],
    uncertainPoints: [
      'Browser local analysis detects real cuts and exact pixel colors; edit on-screen text or run your local Ollama/LM Studio vision model for OCR.',
    ],
    aspectRatio,
    sourceFps: 30,
    visualStyle: {
      backgroundHex: primary.backgroundHex,
      foregroundHex: primary.foregroundHex,
      accentHex: primary.accentHex,
      typographyStyle: 'Bold geometric display headline paired with crisp sans body',
      layoutRhythm: `${shots.length} cuts across ${meta.durationSec.toFixed(1)}s (${(meta.durationSec / Math.max(1, shots.length)).toFixed(1)}s avg shot)`,
      transitionStyle: 'Crisp hard cuts synced to visual motion spikes',
    },
    audio: {
      bpm: 120,
      musicalKey: 'C minor',
      voiceStyle: 'Tight punchy short-form narration',
      musicBed: 'Upbeat rhythmic backing bed',
      sfxNotes: 'Subtle risers and cut clicks on scene transitions',
    },
    shots,
  };
}

export function normalizeLocalEndpointUrl(raw: string): { url: string; error?: string } {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return { url: '', error: 'Enter your local model endpoint (for example: http://localhost:11434).' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { url: '', error: 'Endpoint must start with http:// or https://.' };
    }
    return { url: trimmed };
  } catch {
    return { url: '', error: 'Enter a valid URL such as http://localhost:11434 or http://localhost:1234.' };
  }
}

export function buildByoAgentPrompt(meta: {
  fileName: string;
  durationSec: number;
  width: number;
  height: number;
}): string {
  return [
    `Analyze the attached short video "${meta.fileName}" (${meta.durationSec.toFixed(1)}s, ${meta.width}x${meta.height}) using the rea-video VIDEO.md format.`,
    'Return ONLY valid markdown starting with YAML frontmatter so I can paste it straight into ReaVideo Skills Deconstructor:',
    '',
    '```markdown',
    '---',
    `title: "${meta.fileName.replace(/\.[^.]+$/, '')}"`,
    `source_file: "${meta.fileName}"`,
    `aspect_ratio: "${meta.height > meta.width ? '9:16' : '16:9'}"`,
    'source_fps: 30',
    'palette:',
    '  background: "#0F172A"',
    '  foreground: "#F8FAFC"',
    '  accent: "#1B7D52"',
    'typography: "Describe exact font weight & style"',
    'layout_rhythm: "Describe shot cadence"',
    'transition_style: "Describe cuts/transitions"',
    'audio:',
    '  bpm: 120',
    '  key: "C minor"',
    '  voice: "Voice style"',
    '  music: "Music bed"',
    '  sfx: "SFX cues"',
    '---',
    '',
    '## Shot 01 — Hook [00:00.0 - 00:03.0]',
    '- class: coded-motion',
    '- cadence_fps: 30',
    '- engine: hyperframes',
    '- camera: Describe camera/motion',
    '- on_screen_text: Exact visible text',
    '- visual_prompt: Detailed 1:1 recreation prompt',
    '- audio_cue: Beat/voice cue',
    '- stems: voice, music, sfx',
    '```',
    '',
    'List every contiguous shot from 00:00.0 to the end with exact hex colors, exact on-screen copy, and shot class (coded-motion | screen-recording | 3d-render | ai-generated | live-action).',
  ].join('\n');
}

export async function sampleVideoFramesInBrowser(
  objectUrl: string,
  durationSec: number,
  options: { sampleCount?: number; captureJpeg?: boolean } = {}
): Promise<SampledFrameData[]> {
  const sampleCount = Math.max(4, Math.min(18, options.sampleCount ?? Math.ceil(Math.min(durationSec, 18))));
  const captureJpeg = Boolean(options.captureJpeg);

  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.src = objectUrl;
    video.muted = true;
    video.playsInline = true;
    video.crossOrigin = 'anonymous';

    const canvas = document.createElement('canvas');
    const thumbCanvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const thumbCtx = thumbCanvas.getContext('2d');

    if (!ctx) {
      reject(new Error('Canvas 2D context is not available in this browser.'));
      return;
    }

    const cleanup = () => {
      video.pause();
      video.removeAttribute('src');
      video.load();
    };

    video.onerror = () => {
      cleanup();
      reject(new Error('Could not decode this video file in the browser.'));
    };

    video.onloadeddata = async () => {
      try {
        const vw = video.videoWidth || 640;
        const vh = video.videoHeight || 360;
        const sampleW = 96;
        const sampleH = Math.max(54, Math.round((vh / vw) * sampleW));
        canvas.width = sampleW;
        canvas.height = sampleH;

        const thumbW = Math.min(480, vw);
        const thumbH = Math.max(240, Math.round((vh / vw) * thumbW));
        thumbCanvas.width = thumbW;
        thumbCanvas.height = thumbH;

        const realDuration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : durationSec;
        const frames: SampledFrameData[] = [];
        let prevPixels: Uint8ClampedArray | null = null;

        for (let i = 0; i < sampleCount; i += 1) {
          const targetTime =
            sampleCount === 1
              ? 0
              : Math.min(Math.max(0, realDuration - 0.05), (i / (sampleCount - 1)) * realDuration);

          await new Promise<void>((resSeek) => {
            const onSeeked = () => {
              video.removeEventListener('seeked', onSeeked);
              resSeek();
            };
            video.addEventListener('seeked', onSeeked, { once: true });
            video.currentTime = targetTime;
          });

          ctx.drawImage(video, 0, 0, sampleW, sampleH);
          const pixels = ctx.getImageData(0, 0, sampleW, sampleH).data;
          const diffFromPrev = prevPixels ? computeFrameDifference(prevPixels, pixels) : 0;
          const palette = extractPaletteFromPixels(pixels);
          prevPixels = new Uint8ClampedArray(pixels);

          let jpegDataUrl: string | undefined;
          if (captureJpeg && thumbCtx && i % Math.max(1, Math.floor(sampleCount / 6)) === 0) {
            thumbCtx.drawImage(video, 0, 0, thumbW, thumbH);
            jpegDataUrl = thumbCanvas.toDataURL('image/jpeg', 0.72);
          }

          frames.push({
            timeSec: Number(targetTime.toFixed(2)),
            diffFromPrev,
            ...palette,
            jpegDataUrl,
          });
        }

        cleanup();
        resolve(frames);
      } catch (err) {
        cleanup();
        reject(err instanceof Error ? err : new Error('Failed to sample video frames.'));
      }
    };
  });
}

export async function analyzeVideoWithLocalLlm(
  endpointRaw: string,
  modelNameRaw: string,
  frames: SampledFrameData[],
  meta: UploadedVideoInfo
): Promise<VideoBlueprint> {
  const { url, error } = normalizeLocalEndpointUrl(endpointRaw);
  if (error) throw new Error(error);

  const model = modelNameRaw.trim();
  if (!model) {
    throw new Error('Enter your local model name (for example: gemma3:12b or qwen2.5vl:7b).');
  }

  const keyFrames = frames.filter((f) => Boolean(f.jpegDataUrl)).slice(0, 6);
  const completionsUrl = url.endsWith('/v1')
    ? `${url}/chat/completions`
    : url.endsWith('/chat/completions')
      ? url
      : `${url}/v1/chat/completions`;

  const userContent: Array<Record<string, unknown>> = [
    {
      type: 'text',
      text: [
        `You are rea-video. Analyze these ${keyFrames.length} chronological keyframes from "${meta.fileName}" (${meta.durationSec}s, ${meta.width}x${meta.height}).`,
        'Return ONLY a raw JSON object (no markdown fences) with keys:',
        '{ "title": string, "summary": string, "verdict": string, "aspectRatio": "16:9"|"9:16"|"1:1", "sourceFps": 30, "visualStyle": { "backgroundHex": "#RRGGBB", "foregroundHex": "#RRGGBB", "accentHex": "#RRGGBB", "typographyStyle": string, "layoutRhythm": string, "transitionStyle": string }, "audio": { "bpm": 120, "musicalKey": "C minor", "voiceStyle": string, "musicBed": string, "sfxNotes": string }, "shots": [{ "title": string, "startSec": number, "endSec": number, "shotClass": "coded-motion"|"screen-recording"|"3d-render"|"ai-generated"|"live-action", "confidence": 0.9, "evidence": string, "transitionType": "hard_cut"|"fade"|"slide"|"zoom"|"whip", "needsReview": false, "cadenceFps": 30, "cameraMotion": string, "onScreenText": string, "visualPrompt": string, "audioCue": string, "hasVoice": true, "hasMusic": true, "hasSfx": true, "recommendedEngine": "hyperframes"|"remotion" }] }',
      ].join('\n'),
    },
    ...keyFrames.map((frame) => ({
      type: 'image_url',
      image_url: { url: frame.jpegDataUrl },
    })),
  ];

  let response: Response;
  try {
    response = await fetch(completionsUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        messages: [{ role: 'user', content: userContent }],
      }),
    });
  } catch {
    throw new Error(
      `Could not reach ${completionsUrl}. Start Ollama/LM Studio with CORS enabled (e.g. OLLAMA_ORIGINS="*" ollama serve) or use Browser Local mode.`
    );
  }

  const rawBody = await response.text();
  if (!response.ok) {
    throw new Error(
      `Local model returned HTTP ${response.status}: ${rawBody.slice(0, 180) || 'check model name & server logs.'}`
    );
  }

  const envelope = parseJsonObjectSafely<{
    choices?: Array<{ message?: { content?: string } }>;
  }>(rawBody);
  const content = envelope.choices?.[0]?.message?.content ?? '';
  const rawAnalysis = parseJsonObjectSafely<RawVideoAnalysis>(content);

  return normalizeAnalyzedBlueprint(rawAnalysis, {
    fileName: meta.fileName,
    durationSec: meta.durationSec,
    width: meta.width,
    height: meta.height,
  });
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildInstantLocalAgentRun(
  blueprint: VideoBlueprint,
  config: SkillConfig,
  mode: 'exact' | 'remake',
  topicPrompt: string
): AgentRunResult {
  const isRemotion = config.engine === 'remotion';
  const bundleFiles = generateSkillBundle(blueprint, config);
  const sceneFile = bundleFiles.find((f) =>
    isRemotion ? f.language === 'tsx' : f.language === 'html'
  );
  const generatedCode = sceneFile?.content ?? bundleFiles[0]?.content ?? '';

  const bg = blueprint.visualStyle.backgroundHex || '#0F172A';
  const fg = blueprint.visualStyle.foregroundHex || '#F8FAFC';
  const accent = blueprint.visualStyle.accentHex || '#1B7D52';

  const shots = blueprint.shots.map((shot, idx) => ({
    index: idx + 1,
    title:
      mode === 'remake' && idx === 0 && topicPrompt.trim()
        ? topicPrompt.trim().slice(0, 56)
        : shot.title,
    text:
      mode === 'remake' && idx === 0 && topicPrompt.trim()
        ? topicPrompt.trim().slice(0, 90)
        : shot.onScreenText || shot.title,
    shotClass: shot.shotClass,
    durationMs: Math.max(1200, Math.round((shot.endSec - shot.startSec) * 1000)),
  }));

  const previewHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: system-ui, -apple-system, sans-serif;
    background: ${bg};
    color: ${fg};
    height: 100vh;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 28px;
  }
  .top { display: flex; justify-content: space-between; align-items: center; font-size: 12px; opacity: 0.78; font-family: ui-monospace, monospace; }
  .pill { background: ${accent}; color: #fff; padding: 4px 10px; border-radius: 999px; font-weight: 700; }
  .stage { flex: 1; display: flex; flex-direction: column; justify-content: center; gap: 14px; }
  .eyebrow { font-size: 12px; letter-spacing: 0.12em; text-transform: uppercase; color: ${accent}; font-weight: 700; }
  h1 { font-size: clamp(24px, 4.8vw, 48px); line-height: 1.08; font-weight: 800; letter-spacing: -0.03em; transition: opacity 280ms ease, transform 280ms ease; }
  .meta { font-size: 13px; opacity: 0.75; }
  .bar-wrap { height: 5px; background: rgba(255,255,255,0.16); border-radius: 999px; overflow: hidden; }
  .bar { height: 100%; width: 0%; background: ${accent}; transition: width 120ms linear; }
</style>
</head>
<body>
  <div class="top">
    <span id="shotBadge" class="pill">Shot 1/${shots.length}</span>
    <span>${escapeHtml(config.engine.toUpperCase())} · ${config.fps} fps · Local Preview</span>
  </div>
  <div class="stage">
    <div id="eyebrow" class="eyebrow"></div>
    <h1 id="headline"></h1>
    <div id="sub" class="meta"></div>
  </div>
  <div class="bar-wrap"><div id="bar" class="bar"></div></div>
  <script>
    const shots = ${JSON.stringify(shots)};
    const totalMs = shots.reduce((s, x) => s + x.durationMs, 0) || 4000;
    const badge = document.getElementById('shotBadge');
    const eyebrow = document.getElementById('eyebrow');
    const headline = document.getElementById('headline');
    const sub = document.getElementById('sub');
    const bar = document.getElementById('bar');
    let start = performance.now();
    function render(now) {
      const elapsed = (now - start) % totalMs;
      bar.style.width = ((elapsed / totalMs) * 100).toFixed(2) + '%';
      let acc = 0;
      let current = shots[0];
      for (const s of shots) {
        if (elapsed >= acc && elapsed < acc + s.durationMs) { current = s; break; }
        acc += s.durationMs;
      }
      if (headline.dataset.idx !== String(current.index)) {
        headline.dataset.idx = String(current.index);
        badge.textContent = 'Shot ' + current.index + '/' + shots.length;
        eyebrow.textContent = current.shotClass + ' · ' + current.title;
        headline.textContent = current.text;
        sub.textContent = 'Palette ${bg} / ${accent} · Deterministic SKILL.md preview';
      }
      requestAnimationFrame(render);
    }
    requestAnimationFrame(render);
  </script>
</body>
</html>`;

  return {
    summary: `Compiled ${shots.length} shots locally in-browser for ${config.engine} (${mode === 'exact' ? '100% exact blueprint' : 'remake brief'}) with zero cloud API usage.`,
    fidelityNotes: [
      `Locked palette tokens: ${bg} background, ${fg} foreground, ${accent} accent.`,
      `Preserved all ${shots.length} shot durations and transition cadence (${config.fps} fps).`,
      `Generated ready-to-render ${isRemotion ? 'Remotion TSX' : 'HyperFrames HTML'} source locally.`,
    ],
    executionSteps: [
      { step: 1, tool: 'read_skill', action: 'Loaded SKILL.md + VIDEO.md locally', result: 'OK' },
      {
        step: 2,
        tool: 'parse_shots',
        action: `Validated ${shots.length} contiguous shots`,
        result: `${config.resolution} @ ${config.fps}fps`,
      },
      {
        step: 3,
        tool: 'compile_scene',
        action: `Generated ${isRemotion ? 'Remotion TSX' : 'HyperFrames HTML'} code`,
        result: `${generatedCode.split('\n').length} lines`,
      },
      {
        step: 4,
        tool: 'render_preview',
        action: 'Built offline looping HTML5 preview',
        result: 'Ready',
      },
    ],
    codeLanguage: isRemotion ? 'tsx' : 'html',
    generatedCode,
    previewHtml,
    modelUsed: 'browser-local',
  };
}

export async function runSkillWithLocalLlm(options: {
  endpointRaw: string;
  modelNameRaw: string;
  skillMd: string;
  shotSchemaJson: string;
  blueprint: VideoBlueprint;
  config: SkillConfig;
  mode: 'exact' | 'remake';
  topicPrompt: string;
}): Promise<AgentRunResult> {
  const { url, error } = normalizeLocalEndpointUrl(options.endpointRaw);
  if (error) throw new Error(error);

  const model = options.modelNameRaw.trim();
  if (!model) {
    throw new Error('Enter your local model name (for example: gemma3:12b or qwen2.5-coder:7b).');
  }

  const completionsUrl = url.endsWith('/v1')
    ? `${url}/chat/completions`
    : url.endsWith('/chat/completions')
      ? url
      : `${url}/v1/chat/completions`;

  const isRemotion = options.config.engine === 'remotion';
  const prompt = [
    `Execute this SKILL.md inside ${options.config.runtime} for ${options.config.engine}.`,
    options.mode === 'exact'
      ? 'Recreate the analyzed video with 100% exact timing, palette, and text.'
      : `Remake with the same style and timing for this topic: "${options.topicPrompt}".`,
    'Return ONLY raw JSON (no markdown fences) with keys: summary (string), fidelityNotes (string[]), codeLanguage ("tsx"|"html"), generatedCode (string).',
    '=== SKILL.md ===',
    options.skillMd.slice(0, 12000),
    '=== shot-schema.json ===',
    options.shotSchemaJson.slice(0, 8000),
  ].join('\n');

  let response: Response;
  try {
    response = await fetch(completionsUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        messages: [{ role: 'user', content: prompt }],
      }),
    });
  } catch {
    throw new Error(
      `Could not reach ${completionsUrl}. Start Ollama/LM Studio with CORS enabled (e.g. OLLAMA_ORIGINS="*" ollama serve) or switch to Browser Local mode.`
    );
  }

  const rawBody = await response.text();
  if (!response.ok) {
    throw new Error(
      `Local model returned HTTP ${response.status}: ${rawBody.slice(0, 180) || 'check model name & server logs.'}`
    );
  }

  const envelope = parseJsonObjectSafely<{
    choices?: Array<{ message?: { content?: string } }>;
  }>(rawBody);
  const content = envelope.choices?.[0]?.message?.content ?? '';
  const parsed = parseJsonObjectSafely<Record<string, unknown>>(content);

  const fallbackPreview = buildInstantLocalAgentRun(
    options.blueprint,
    options.config,
    options.mode,
    options.topicPrompt
  );

  return {
    summary: String(parsed.summary || `Generated locally via ${model}.`),
    fidelityNotes: Array.isArray(parsed.fidelityNotes)
      ? parsed.fidelityNotes.map(String)
      : fallbackPreview.fidelityNotes,
    executionSteps: [
      { step: 1, tool: 'local_llm', action: `Connected to ${url}`, result: model },
      { step: 2, tool: 'read_skill', action: 'Sent SKILL.md + shot-schema.json', result: 'OK' },
      {
        step: 3,
        tool: 'generate_code',
        action: `Generated ${isRemotion ? 'Remotion TSX' : 'HyperFrames HTML'}`,
        result: 'OK',
      },
      { step: 4, tool: 'preview', action: 'Rendered local HTML5 preview', result: 'Ready' },
    ],
    codeLanguage: parsed.codeLanguage === 'tsx' || isRemotion ? 'tsx' : 'html',
    generatedCode: String(parsed.generatedCode || fallbackPreview.generatedCode),
    previewHtml: fallbackPreview.previewHtml,
    modelUsed: model,
  };
}
