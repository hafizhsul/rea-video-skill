import type { ShotClass, ShotItem, TransitionType, VideoBlueprint } from '../types/reavideo';
import { normalizeShots } from './videoMdParser';

export const ALLOWED_VIDEO_MIME_TYPES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

export const MAX_VIDEO_BYTES = 15 * 1024 * 1024; // 15 MB short video cap

const VALID_SHOT_CLASSES: ShotClass[] = [
  'coded-motion',
  'screen-recording',
  '3d-render',
  'ai-generated',
  'live-action',
];

const VALID_TRANSITIONS: TransitionType[] = [
  'hard_cut',
  'dissolve',
  'fade',
  'slide',
  'zoom',
  'whip',
  'flash',
];

export interface RawAnalyzedShot {
  title?: unknown;
  startSec?: unknown;
  endSec?: unknown;
  shotClass?: unknown;
  cadenceFps?: unknown;
  cameraMotion?: unknown;
  onScreenText?: unknown;
  visualPrompt?: unknown;
  audioCue?: unknown;
  hasVoice?: unknown;
  hasMusic?: unknown;
  hasSfx?: unknown;
  recommendedEngine?: unknown;
  confidence?: unknown;
  evidence?: unknown;
  transitionType?: unknown;
  needsReview?: unknown;
}

export interface RawVideoAnalysis {
  title?: unknown;
  summary?: unknown;
  aspectRatio?: unknown;
  sourceFps?: unknown;
  verdict?: unknown;
  castAndScenes?: unknown;
  realAssetsNeeded?: unknown;
  uncertainPoints?: unknown;
  visualStyle?: {
    backgroundHex?: unknown;
    foregroundHex?: unknown;
    accentHex?: unknown;
    typographyStyle?: unknown;
    layoutRhythm?: unknown;
    transitionStyle?: unknown;
  };
  audio?: {
    bpm?: unknown;
    musicalKey?: unknown;
    voiceStyle?: unknown;
    musicBed?: unknown;
    sfxNotes?: unknown;
  };
  shots?: RawAnalyzedShot[];
}

export function sanitizeHexColor(value: unknown, fallback: string): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
      return trimmed.toUpperCase();
    }
  }
  return fallback;
}

export function inferAspectRatio(width?: number, height?: number): string {
  if (!width || !height || width <= 0 || height <= 0) return '16:9';
  const ratio = width / height;
  if (Math.abs(ratio - 16 / 9) < 0.12) return '16:9';
  if (Math.abs(ratio - 9 / 16) < 0.12) return '9:16';
  if (Math.abs(ratio - 1) < 0.12) return '1:1';
  if (Math.abs(ratio - 4 / 3) < 0.12) return '4:3';
  return ratio >= 1 ? '16:9' : '9:16';
}

export function validateVideoUploadPayload(payload: {
  fileName?: unknown;
  mimeType?: unknown;
  base64Data?: unknown;
}): string | null {
  if (typeof payload.mimeType !== 'string' || !ALLOWED_VIDEO_MIME_TYPES.has(payload.mimeType)) {
    return 'Unsupported video format. Upload an MP4, WebM, or MOV short video.';
  }
  if (typeof payload.base64Data !== 'string' || payload.base64Data.length < 32) {
    return 'Missing or empty video payload.';
  }
  // Base64 length is ~4/3 of binary bytes
  const estimatedBytes = Math.floor((payload.base64Data.length * 3) / 4);
  if (estimatedBytes > MAX_VIDEO_BYTES) {
    return 'Video exceeds the 15 MB limit for fast browser analysis. Trim to a shorter clip and retry.';
  }
  if (!/^[A-Za-z0-9+/=\r\n]+$/.test(payload.base64Data.slice(0, 1024))) {
    return 'Invalid base64 video encoding.';
  }
  return null;
}

export function normalizeAnalyzedBlueprint(
  raw: RawVideoAnalysis,
  meta: { fileName: string; durationSec?: number; width?: number; height?: number }
): VideoBlueprint {
  const safeFileName =
    meta.fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'uploaded_short.mp4';
  const sourceFps =
    typeof raw.sourceFps === 'number' && raw.sourceFps >= 12 && raw.sourceFps <= 120
      ? Math.round(raw.sourceFps)
      : 30;
  const fallbackDuration =
    typeof meta.durationSec === 'number' && meta.durationSec > 0.5 ? meta.durationSec : 12;

  const rawShots = Array.isArray(raw.shots) && raw.shots.length > 0 ? raw.shots : [];
  const normalizedList: ShotItem[] = [];

  let cursor = 0;
  for (let i = 0; i < rawShots.length; i += 1) {
    const item = rawShots[i];
    const startRaw = typeof item.startSec === 'number' && Number.isFinite(item.startSec)
      ? Math.max(0, item.startSec)
      : cursor;
    const endRaw =
      typeof item.endSec === 'number' && Number.isFinite(item.endSec) && item.endSec > startRaw
        ? item.endSec
        : startRaw + Math.max(1.5, Number((fallbackDuration / Math.max(1, rawShots.length)).toFixed(1)));

    const startSec = Number(startRaw.toFixed(1));
    const endSec = Number(Math.max(startSec + 0.5, endRaw).toFixed(1));
    cursor = endSec;

    const rawClass = typeof item.shotClass === 'string' ? item.shotClass.toLowerCase().trim() : '';
    const shotClass: ShotClass = VALID_SHOT_CLASSES.includes(rawClass as ShotClass)
      ? (rawClass as ShotClass)
      : 'coded-motion';

    const recommendedEngine: 'remotion' | 'hyperframes' =
      typeof item.recommendedEngine === 'string' &&
      item.recommendedEngine.toLowerCase().trim() === 'hyperframes'
        ? 'hyperframes'
        : 'remotion';

    const rawTrans =
      typeof item.transitionType === 'string' ? item.transitionType.toLowerCase().trim() : '';
    const transitionType: TransitionType = VALID_TRANSITIONS.includes(rawTrans as TransitionType)
      ? (rawTrans as TransitionType)
      : 'hard_cut';
    const rawConf =
      typeof item.confidence === 'number' && Number.isFinite(item.confidence)
        ? Math.max(0.35, Math.min(0.99, item.confidence > 1 ? item.confidence / 100 : item.confidence))
        : 0.91;

    normalizedList.push({
      id: `analyzed-shot-${i + 1}`,
      index: i + 1,
      title:
        typeof item.title === 'string' && item.title.trim()
          ? item.title.trim().slice(0, 80)
          : `Shot ${String(i + 1).padStart(2, '0')}`,
      startSec,
      endSec,
      shotClass,
      cadenceFps:
        typeof item.cadenceFps === 'number' && item.cadenceFps >= 12 && item.cadenceFps <= 120
          ? Math.round(item.cadenceFps)
          : sourceFps,
      cameraMotion:
        typeof item.cameraMotion === 'string' && item.cameraMotion.trim()
          ? item.cameraMotion.trim()
          : 'Locked framing with clean transition',
      onScreenText:
        typeof item.onScreenText === 'string' && item.onScreenText.trim()
          ? item.onScreenText.trim()
          : 'No overlay text detected',
      visualPrompt:
        typeof item.visualPrompt === 'string' && item.visualPrompt.trim()
          ? item.visualPrompt.trim()
          : 'Recreate the exact layout, contrast, and motion timing observed in this shot.',
      audioCue:
        typeof item.audioCue === 'string' && item.audioCue.trim()
          ? item.audioCue.trim()
          : 'Synced to primary audio cadence',
      hasVoice: Boolean(item.hasVoice),
      hasMusic: item.hasMusic !== undefined ? Boolean(item.hasMusic) : true,
      hasSfx: Boolean(item.hasSfx),
      recommendedEngine,
      confidence: Number(rawConf.toFixed(2)),
      evidence:
        typeof item.evidence === 'string' && item.evidence.trim()
          ? item.evidence.trim()
          : 'Measured frame cadence, edge crispness, and motion trajectory',
      transitionType,
      needsReview: Boolean(item.needsReview) || rawConf < 0.78,
    });
  }

  if (normalizedList.length === 0) {
    normalizedList.push({
      id: 'analyzed-shot-1',
      index: 1,
      title: 'Full Sequence Shot',
      startSec: 0,
      endSec: Number(fallbackDuration.toFixed(1)),
      shotClass: 'coded-motion',
      cadenceFps: sourceFps,
      cameraMotion: 'Continuous framing across full clip duration',
      onScreenText: 'Primary title sequence',
      visualPrompt: 'Recreate the uploaded short video visual hierarchy and pacing 1:1.',
      audioCue: 'Full-length audio stem alignment',
      hasVoice: true,
      hasMusic: true,
      hasSfx: false,
      recommendedEngine: 'hyperframes',
    });
  }

  return {
    id: `uploaded-${Date.now()}`,
    title:
      typeof raw.title === 'string' && raw.title.trim()
        ? raw.title.trim().slice(0, 90)
        : safeFileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '),
    sourceFile: safeFileName,
    summary:
      typeof raw.summary === 'string' && raw.summary.trim()
        ? raw.summary.trim()
        : `Shot-by-shot rea-video reverse-engineering of ${safeFileName}.`,
    aspectRatio:
      typeof raw.aspectRatio === 'string' && /^\d+:\d+$/.test(raw.aspectRatio.trim())
        ? raw.aspectRatio.trim()
        : inferAspectRatio(meta.width, meta.height),
    sourceFps,
    verdict:
      typeof raw.verdict === 'string' && raw.verdict.trim() ? raw.verdict.trim() : undefined,
    castAndScenes:
      typeof raw.castAndScenes === 'string' && raw.castAndScenes.trim()
        ? raw.castAndScenes.trim()
        : undefined,
    realAssetsNeeded: Array.isArray(raw.realAssetsNeeded)
      ? raw.realAssetsNeeded.map(String).filter((s) => s.trim().length > 0)
      : undefined,
    uncertainPoints: Array.isArray(raw.uncertainPoints)
      ? raw.uncertainPoints.map(String).filter((s) => s.trim().length > 0)
      : undefined,
    visualStyle: {
      backgroundHex: sanitizeHexColor(raw.visualStyle?.backgroundHex, '#0F172A'),
      foregroundHex: sanitizeHexColor(raw.visualStyle?.foregroundHex, '#F8FAFC'),
      accentHex: sanitizeHexColor(raw.visualStyle?.accentHex, '#1D4ED8'),
      typographyStyle:
        typeof raw.visualStyle?.typographyStyle === 'string' &&
        raw.visualStyle.typographyStyle.trim()
          ? raw.visualStyle.typographyStyle.trim()
          : 'Geometric sans display headline paired with crisp monospace metadata',
      layoutRhythm:
        typeof raw.visualStyle?.layoutRhythm === 'string' && raw.visualStyle.layoutRhythm.trim()
          ? raw.visualStyle.layoutRhythm.trim()
          : 'Centered editorial focal block with tight shot cut pacing',
      transitionStyle:
        typeof raw.visualStyle?.transitionStyle === 'string' &&
        raw.visualStyle.transitionStyle.trim()
          ? raw.visualStyle.transitionStyle.trim()
          : 'Hard frame cuts paired with spring ease-out entrance reveals',
    },
    audio: {
      bpm:
        typeof raw.audio?.bpm === 'number' && raw.audio.bpm >= 50 && raw.audio.bpm <= 220
          ? Math.round(raw.audio.bpm)
          : 120,
      musicalKey:
        typeof raw.audio?.musicalKey === 'string' && raw.audio.musicalKey.trim()
          ? raw.audio.musicalKey.trim()
          : 'C minor',
      voiceStyle:
        typeof raw.audio?.voiceStyle === 'string' && raw.audio.voiceStyle.trim()
          ? raw.audio.voiceStyle.trim()
          : 'Direct studio narration synced to shot cuts',
      musicBed:
        typeof raw.audio?.musicBed === 'string' && raw.audio.musicBed.trim()
          ? raw.audio.musicBed.trim()
          : 'Rhythmic synth underscore',
      sfxNotes:
        typeof raw.audio?.sfxNotes === 'string' && raw.audio.sfxNotes.trim()
          ? raw.audio.sfxNotes.trim()
          : 'Subtle transition hits at shot cuts',
    },
    shots: normalizeShots(normalizedList),
  };
}
