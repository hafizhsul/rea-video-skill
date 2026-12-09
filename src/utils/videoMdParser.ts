import type { ShotClass, ShotItem, VideoBlueprint } from '../types/reavideo';

const VALID_SHOT_CLASSES: ShotClass[] = [
  'coded-motion',
  'screen-recording',
  '3d-render',
  'ai-generated',
  'live-action',
];

export function formatTimecode(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  const wholeSecs = Math.floor(secs);
  const tenths = Math.round((secs - wholeSecs) * 10);
  const carriedSecs = tenths === 10 ? wholeSecs + 1 : wholeSecs;
  const displayTenths = tenths === 10 ? 0 : tenths;
  const finalMins = carriedSecs >= 60 ? mins + 1 : mins;
  const finalSecs = carriedSecs % 60;
  return `${String(finalMins).padStart(2, '0')}:${String(finalSecs).padStart(2, '0')}.${displayTenths}`;
}

export function parseTimecode(raw: string): number | null {
  const trimmed = raw.trim();
  const mmssMatch = /^(\d{1,2}):(\d{2}(?:\.\d+)?)$/.exec(trimmed);
  if (mmssMatch) {
    const minutes = Number(mmssMatch[1]);
    const seconds = Number(mmssMatch[2]);
    if (Number.isNaN(minutes) || Number.isNaN(seconds) || seconds >= 60) {
      return null;
    }
    return Number((minutes * 60 + seconds).toFixed(2));
  }
  const plainSecMatch = /^(\d+(?:\.\d+)?)s?$/i.exec(trimmed);
  if (plainSecMatch) {
    const val = Number(plainSecMatch[1]);
    return Number.isNaN(val) ? null : Number(val.toFixed(2));
  }
  return null;
}

export function getBlueprintDuration(blueprint: VideoBlueprint): number {
  if (blueprint.shots.length === 0) return 0;
  return Number(
    Math.max(...blueprint.shots.map((shot) => Math.max(shot.endSec, shot.startSec))).toFixed(2)
  );
}

export function getTotalFrames(durationSec: number, fps: number): number {
  return Math.max(1, Math.round(durationSec * fps));
}

export function normalizeShots(shots: ShotItem[]): ShotItem[] {
  return [...shots]
    .sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec)
    .map((shot, idx) => ({
      ...shot,
      index: idx + 1,
    }));
}

export function calculateBlueprintStats(blueprint: VideoBlueprint, targetFps: number) {
  const durationSec = getBlueprintDuration(blueprint);
  const totalFrames = getTotalFrames(durationSec, targetFps);
  const byClass: Record<ShotClass, number> = {
    'coded-motion': 0,
    'screen-recording': 0,
    '3d-render': 0,
    'ai-generated': 0,
    'live-action': 0,
  };

  let remotionCount = 0;
  let hyperframesCount = 0;

  for (const shot of blueprint.shots) {
    byClass[shot.shotClass] += 1;
    if (shot.recommendedEngine === 'remotion') {
      remotionCount += 1;
    } else {
      hyperframesCount += 1;
    }
  }

  return {
    shotCount: blueprint.shots.length,
    durationSec,
    totalFrames,
    byClass,
    remotionCount,
    hyperframesCount,
  };
}

export function serializeVideoMd(blueprint: VideoBlueprint): string {
  const duration = getBlueprintDuration(blueprint);
  const lines: string[] = [
    '---',
    `title: "${blueprint.title.replace(/"/g, '\\"')}"`,
    `source_file: "${blueprint.sourceFile}"`,
    `duration_sec: ${duration.toFixed(1)}`,
    `aspect_ratio: "${blueprint.aspectRatio}"`,
    `source_fps: ${blueprint.sourceFps}`,
    `background_hex: "${blueprint.visualStyle.backgroundHex}"`,
    `foreground_hex: "${blueprint.visualStyle.foregroundHex}"`,
    `accent_hex: "${blueprint.visualStyle.accentHex}"`,
    `audio_bpm: ${blueprint.audio.bpm}`,
    `audio_key: "${blueprint.audio.musicalKey}"`,
    '---',
    '',
    `# VIDEO.md — ${blueprint.title}`,
    '',
    blueprint.summary,
    '',
    '## Visual Design Tokens (100% Fidelity Lock)',
    '',
    `- **Palette**: Background \`${blueprint.visualStyle.backgroundHex}\` · Foreground \`${blueprint.visualStyle.foregroundHex}\` · Accent \`${blueprint.visualStyle.accentHex}\``,
    `- **Typography**: ${blueprint.visualStyle.typographyStyle}`,
    `- **Layout Rhythm**: ${blueprint.visualStyle.layoutRhythm}`,
    `- **Transitions**: ${blueprint.visualStyle.transitionStyle}`,
    '',
    '## Audio Stems & Timing',
    '',
    `- **Tempo / Key**: ${blueprint.audio.bpm} BPM (${blueprint.audio.musicalKey})`,
    `- **Voice Track**: ${blueprint.audio.voiceStyle}`,
    `- **Music Bed**: ${blueprint.audio.musicBed}`,
    `- **SFX Notes**: ${blueprint.audio.sfxNotes}`,
    '',
    '## Shot Breakdown',
    '',
  ];

  const sorted = normalizeShots(blueprint.shots);
  for (const shot of sorted) {
    const stems = [
      shot.hasVoice ? 'voice' : null,
      shot.hasMusic ? 'music' : null,
      shot.hasSfx ? 'sfx' : null,
    ]
      .filter(Boolean)
      .join(', ');

    lines.push(
      `### Shot ${String(shot.index).padStart(2, '0')} | ${formatTimecode(shot.startSec)} - ${formatTimecode(shot.endSec)} | ${shot.title}`
    );
    lines.push(`- **Class**: ${shot.shotClass}`);
    lines.push(`- **Cadence**: ${shot.cadenceFps} fps`);
    lines.push(`- **Recommended Engine**: ${shot.recommendedEngine}`);
    lines.push(`- **On-Screen Text**: ${shot.onScreenText}`);
    lines.push(`- **Camera / Motion**: ${shot.cameraMotion}`);
    lines.push(`- **Visual Prompt**: ${shot.visualPrompt}`);
    lines.push(`- **Audio Stems**: ${stems || 'silent'}`);
    lines.push(`- **Audio Cue**: ${shot.audioCue}`);
    lines.push('');
  }

  return lines.join('\n').trim() + '\n';
}

export interface ParseVideoMdResult {
  blueprint: VideoBlueprint | null;
  error: string | null;
}

function extractFrontmatterValue(block: string, key: string): string | null {
  const regex = new RegExp(`^${key}:\\s*(.+)$`, 'm');
  const match = regex.exec(block);
  if (!match) return null;
  return match[1].trim().replace(/^["']|["']$/g, '');
}

export function parseVideoMd(markdown: string): ParseVideoMdResult {
  const trimmed = markdown.trim();
  if (!trimmed) {
    return { blueprint: null, error: 'Paste a VIDEO.md document before importing.' };
  }

  let frontmatter = '';
  let body = trimmed;
  const fmMatch = /^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/.exec(trimmed);
  if (fmMatch) {
    frontmatter = fmMatch[1];
    body = fmMatch[2];
  }

  const titleFromFm = extractFrontmatterValue(frontmatter, 'title');
  const headingMatch = /^#\s+(?:VIDEO\.md\s+[—-]\s+)?(.+)$/m.exec(body);
  const title = titleFromFm || (headingMatch ? headingMatch[1].trim() : 'Imported Video Analysis');
  const sourceFile = extractFrontmatterValue(frontmatter, 'source_file') || 'imported_reference.mp4';
  const aspectRatio = extractFrontmatterValue(frontmatter, 'aspect_ratio') || '16:9';
  const sourceFps = Number(extractFrontmatterValue(frontmatter, 'source_fps') || 30) || 30;
  const backgroundHex = extractFrontmatterValue(frontmatter, 'background_hex') || '#F8FAFC';
  const foregroundHex = extractFrontmatterValue(frontmatter, 'foreground_hex') || '#0F172A';
  const accentHex = extractFrontmatterValue(frontmatter, 'accent_hex') || '#1D4ED8';
  const audioBpm = Number(extractFrontmatterValue(frontmatter, 'audio_bpm') || 120) || 120;
  const audioKey = extractFrontmatterValue(frontmatter, 'audio_key') || 'C minor';

  const shotHeadingRegex =
    /^###\s+Shot\s+\d+\s*\|\s*([0-9:.]+s?)\s*-\s*([0-9:.]+s?)\s*\|\s*(.+)$/gim;
  const matches = [...body.matchAll(shotHeadingRegex)];

  if (matches.length === 0) {
    return {
      blueprint: null,
      error:
        'No valid shot headers found. Expected lines like: ### Shot 01 | 00:00.0 - 00:04.0 | Kinetic Title Hook',
    };
  }

  const shots: ShotItem[] = [];
  for (let i = 0; i < matches.length; i += 1) {
    const current = matches[i];
    const startIdx = (current.index ?? 0) + current[0].length;
    const endIdx = i + 1 < matches.length ? (matches[i + 1].index ?? body.length) : body.length;
    const section = body.slice(startIdx, endIdx);

    const startSec = parseTimecode(current[1]);
    const endSec = parseTimecode(current[2]);
    if (startSec === null || endSec === null || endSec <= startSec) {
      return {
        blueprint: null,
        error: `Invalid timecode range in "${current[0]}". Ensure end time is after start time.`,
      };
    }

    const readField = (label: string, fallback: string) => {
      const m = new RegExp(`^\\s*-\\s*\\*\\*${label}\\*\\*:\\s*(.+)$`, 'im').exec(section);
      return m ? m[1].trim() : fallback;
    };

    const rawClass = readField('Class', 'coded-motion').toLowerCase() as ShotClass;
    const shotClass: ShotClass = VALID_SHOT_CLASSES.includes(rawClass) ? rawClass : 'coded-motion';
    const cadenceRaw = readField('Cadence', `${sourceFps} fps`);
    const cadenceFps = parseInt(cadenceRaw, 10) || sourceFps;
    const engineRaw = readField('Recommended Engine', 'remotion').toLowerCase();
    const recommendedEngine: 'remotion' | 'hyperframes' =
      engineRaw === 'hyperframes' ? 'hyperframes' : 'remotion';
    const stemsRaw = readField('Audio Stems', 'voice, music').toLowerCase();

    shots.push({
      id: `imported-shot-${i + 1}`,
      index: i + 1,
      title: current[3].trim(),
      startSec,
      endSec,
      shotClass,
      cadenceFps,
      cameraMotion: readField('Camera / Motion', 'Locked frame with crisp transition'),
      onScreenText: readField('On-Screen Text', current[3].trim()),
      visualPrompt: readField('Visual Prompt', 'Recreate shot structure from VIDEO.md reference.'),
      audioCue: readField('Audio Cue', 'Sync cut to primary audio downbeat'),
      hasVoice: stemsRaw.includes('voice'),
      hasMusic: stemsRaw.includes('music'),
      hasSfx: stemsRaw.includes('sfx'),
      recommendedEngine,
    });
  }

  return {
    blueprint: {
      id: `imported-${Date.now()}`,
      title,
      sourceFile,
      summary: 'Imported directly from a rea-video VIDEO.md analysis document.',
      aspectRatio,
      sourceFps,
      visualStyle: {
        backgroundHex,
        foregroundHex,
        accentHex,
        typographyStyle: 'Matched to imported VIDEO.md specification',
        layoutRhythm: 'Matched to imported VIDEO.md shot structure',
        transitionStyle: 'Frame-accurate cuts matching VIDEO.md timestamps',
      },
      audio: {
        bpm: audioBpm,
        musicalKey: audioKey,
        voiceStyle: 'Extracted voice stem from VIDEO.md',
        musicBed: 'Extracted music bed from VIDEO.md',
        sfxNotes: 'Extracted transient SFX markers from VIDEO.md',
      },
      shots: normalizeShots(shots),
    },
    error: null,
  };
}
