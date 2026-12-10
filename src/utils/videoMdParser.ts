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

export interface MadeMixEntry {
  shotClass: ShotClass;
  label: string;
  seconds: number;
  percent: number;
}

const SHOT_CLASS_MIX_LABELS: Record<ShotClass, string> = {
  'coded-motion': 'code_render',
  'screen-recording': 'screen_capture',
  '3d-render': 'cg_3d',
  'ai-generated': 'ai_video',
  'live-action': 'live_action',
};

export function computeMadeMix(blueprint: VideoBlueprint): MadeMixEntry[] {
  const totals: Record<ShotClass, number> = {
    'coded-motion': 0,
    'screen-recording': 0,
    '3d-render': 0,
    'ai-generated': 0,
    'live-action': 0,
  };
  let sum = 0;
  for (const shot of blueprint.shots) {
    const dur = Math.max(0.1, shot.endSec - shot.startSec);
    totals[shot.shotClass] += dur;
    sum += dur;
  }
  const safeSum = sum || 1;
  return (Object.keys(totals) as ShotClass[])
    .filter((k) => totals[k] > 0)
    .map((shotClass) => ({
      shotClass,
      label: SHOT_CLASS_MIX_LABELS[shotClass],
      seconds: Number(totals[shotClass].toFixed(1)),
      percent: Math.round((totals[shotClass] / safeSum) * 100),
    }))
    .sort((a, b) => b.percent - a.percent);
}

export function getBlueprintVerdict(blueprint: VideoBlueprint): string {
  if (blueprint.verdict && blueprint.verdict.trim()) {
    return blueprint.verdict.trim();
  }
  const mix = computeMadeMix(blueprint)
    .map((m) => `${m.label} ${m.percent}%`)
    .join(' · ');
  return `Mixed production (${mix}); ${blueprint.shots.length} shots @ ${blueprint.sourceFps} fps synced to ${blueprint.audio.bpm} BPM (${blueprint.audio.musicalKey}).`;
}

export function getRealAssetsNeeded(blueprint: VideoBlueprint): string[] {
  if (blueprint.realAssetsNeeded && blueprint.realAssetsNeeded.length > 0) {
    return blueprint.realAssetsNeeded;
  }
  const assets: string[] = [];
  for (const shot of normalizeShots(blueprint.shots)) {
    if (shot.shotClass === 'screen-recording') {
      assets.push(`Shot #${String(shot.index).padStart(2, '0')} (${formatTimecode(shot.startSec)}–${formatTimecode(shot.endSec)}): real UI screen capture — "${shot.title}"`);
    } else if (shot.shotClass === 'live-action') {
      assets.push(`Shot #${String(shot.index).padStart(2, '0')} (${formatTimecode(shot.startSec)}–${formatTimecode(shot.endSec)}): live footage / studio plate — "${shot.title}"`);
    }
  }
  return assets.length > 0
    ? assets
    : ['None required — 100% rebuildable in Remotion or HyperFrames code with zero external footage.'];
}

export function serializeVideoMd(blueprint: VideoBlueprint): string {
  const duration = getBlueprintDuration(blueprint);
  const mix = computeMadeMix(blueprint);
  const madeMixInline = mix.map((m) => `${m.label}: ${m.percent}%`).join(', ');
  const avgConfidence =
    blueprint.shots.length > 0
      ? Math.round(
          (blueprint.shots.reduce((acc, s) => acc + (s.confidence ?? 0.92), 0) /
            blueprint.shots.length) *
            100
        )
      : 92;
  const verdict = getBlueprintVerdict(blueprint);
  const realAssets = getRealAssetsNeeded(blueprint);
  const uncertain =
    blueprint.uncertainPoints && blueprint.uncertainPoints.length > 0
      ? blueprint.uncertainPoints
      : blueprint.shots
          .filter((s) => s.needsReview || (s.confidence ?? 1) < 0.78)
          .map(
            (s) =>
              `Shot #${String(s.index).padStart(2, '0')} (${s.title}): verify production method visually via \`rea-video review\`.`
          );

  const lines: string[] = [
    '---',
    'spec: "VIDEO.md/1.0"',
    `title: "${blueprint.title.replace(/"/g, '\\"')}"`,
    `source_file: "${blueprint.sourceFile}"`,
    `duration_sec: ${duration.toFixed(1)}`,
    `aspect_ratio: "${blueprint.aspectRatio}"`,
    `source_fps: ${blueprint.sourceFps}`,
    `made_mix: "${madeMixInline}"`,
    `confidence: ${(avgConfidence / 100).toFixed(2)}`,
    'readers: ["tool", "vlm", "agent"]',
    `background_hex: "${blueprint.visualStyle.backgroundHex}"`,
    `foreground_hex: "${blueprint.visualStyle.foregroundHex}"`,
    `accent_hex: "${blueprint.visualStyle.accentHex}"`,
    `audio_bpm: ${blueprint.audio.bpm}`,
    `audio_key: "${blueprint.audio.musicalKey}"`,
    '---',
    '',
    `# VIDEO.md — ${blueprint.title}`,
    '',
    `> **Verdict**: ${verdict}`,
    '',
    blueprint.summary,
    '',
    '## Package Map (Read Layer by Layer)',
    '',
    '| Path | ~Tokens | Contents · When to read |',
    '| :--- | :--- | :--- |',
    '| `VIDEO.md` | ~900 | Card, verdict, visual tokens, real assets, shot list · always read first |',
    '| `video/timeline.md` | ~600 | One shot per line (`seen`, `camera`, `made~`, `remake`, `flag`) · structure check |',
    '| `video/rhythm.md` | ~500 | Exact `@frame` cut points, transition types, keyframe markers · required for Remotion/HyperFrames |',
    '| `video/remake.md` | ~700 | Production plan split into code compositing, AI units, real assets & `intent.yaml` · remake phase |',
    '| `packaging/captions.srt` | ~250 | Timed subtitle/on-screen caption lines · overlay sync |',
    '| `report.html` | visual | Reader-friendly breakdown & step-by-step remake report for humans |',
    '',
    '## Visual Design Tokens (100% Fidelity Lock)',
    '',
    `- **Palette**: Background \`${blueprint.visualStyle.backgroundHex}\` · Foreground \`${blueprint.visualStyle.foregroundHex}\` · Accent \`${blueprint.visualStyle.accentHex}\``,
    `- **Typography**: ${blueprint.visualStyle.typographyStyle}`,
    `- **Layout Rhythm**: ${blueprint.visualStyle.layoutRhythm}`,
    `- **Transitions**: ${blueprint.visualStyle.transitionStyle}`,
    '',
    '## Real Assets You Must Supply',
    '',
    ...realAssets.map((item) => `- ${item}`),
    '',
    ...(uncertain.length > 0
      ? ['## Uncertain Points (Run `rea-video review`)', '', ...uncertain.map((u) => `- ${u}`), '']
      : []),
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
    const startFrame = Math.round(shot.startSec * blueprint.sourceFps);
    const endFrame = Math.round(shot.endSec * blueprint.sourceFps);
    const confPct = Math.round((shot.confidence ?? 0.92) * 100);

    lines.push(
      `### Shot ${String(shot.index).padStart(2, '0')} | ${formatTimecode(shot.startSec)} - ${formatTimecode(shot.endSec)} | ${shot.title}`
    );
    lines.push(`- **Class**: ${shot.shotClass}`);
    lines.push(`- **Made~ (Inferred)**: ${SHOT_CLASS_MIX_LABELS[shot.shotClass]} (${confPct}%)`);
    lines.push(`- **Frames**: @${startFrame} → @${endFrame} (${shot.transitionType ?? 'hard_cut'})`);
    lines.push(`- **Cadence**: ${shot.cadenceFps} fps`);
    lines.push(`- **Recommended Engine**: ${shot.recommendedEngine}`);
    lines.push(`- **On-Screen Text**: ${shot.onScreenText}`);
    lines.push(`- **Camera / Motion**: ${shot.cameraMotion}`);
    lines.push(`- **Evidence**: ${shot.evidence ?? 'Frame cadence, vector clarity, and motion curve measurement'}`);
    lines.push(`- **Visual Prompt**: ${shot.visualPrompt}`);
    lines.push(`- **Audio Stems**: ${stems || 'silent'}`);
    lines.push(`- **Audio Cue**: ${shot.audioCue}`);
    lines.push('');
  }

  return lines.join('\n').trim() + '\n';
}

export function serializeTimelineMd(blueprint: VideoBlueprint): string {
  const shots = normalizeShots(blueprint.shots);
  const lines = [
    `# video/timeline.md — ${blueprint.title}`,
    '',
    '> Keys with `~` are inferred (`made~`, `material~`). Keys without `~` are measured or visible in frame.',
    '',
    '| # | time | frames | seen | camera | overlay | made~ | remake | flag |',
    '| :- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |',
  ];

  for (const shot of shots) {
    const fStart = Math.round(shot.startSec * blueprint.sourceFps);
    const fEnd = Math.round(shot.endSec * blueprint.sourceFps);
    const confPct = Math.round((shot.confidence ?? 0.92) * 100);
    const seen = shot.visualPrompt.replace(/\|/g, '/').slice(0, 72);
    const cam = shot.cameraMotion.replace(/\|/g, '/').slice(0, 48);
    const overlay = shot.onScreenText.replace(/\|/g, '/').slice(0, 40);
    const route =
      shot.shotClass === 'coded-motion'
        ? `code (${shot.recommendedEngine})`
        : shot.shotClass === 'screen-recording'
          ? 'supply screen capture'
          : shot.shotClass === 'live-action'
            ? 'shoot live / match LUT'
            : shot.shotClass === '3d-render'
              ? 'Three.js / Blender or video model'
              : 'capsule-cinema / video model';
    const flag = shot.needsReview || confPct < 78 ? 'review' : 'ok';
    lines.push(
      `| ${String(shot.index).padStart(2, '0')} | ${formatTimecode(shot.startSec)}–${formatTimecode(shot.endSec)} | @${fStart}–@${fEnd} | ${seen} | ${cam} | ${overlay} | ${SHOT_CLASS_MIX_LABELS[shot.shotClass]} (${confPct}%) | ${route} | ${flag} |`
    );
  }

  return lines.join('\n') + '\n';
}

export function serializeRhythmMd(blueprint: VideoBlueprint, targetFps?: number): string {
  const fps = targetFps ?? blueprint.sourceFps;
  const duration = getBlueprintDuration(blueprint);
  const shots = normalizeShots(blueprint.shots);
  const cpm = duration > 0 ? ((shots.length / duration) * 60).toFixed(1) : '0.0';
  const avgLen = shots.length > 0 ? (duration / shots.length).toFixed(2) : '0.00';

  const lines = [
    `# video/rhythm.md — ${blueprint.title}`,
    '',
    '> Following `rea-video` code-render rules: schedule Remotion `<Sequence>` and HyperFrames keyframes by exact `@frame` numbers, never rounded seconds.',
    '',
    `- **Source FPS**: ${fps} fps`,
    `- **Total Duration**: ${duration.toFixed(2)}s (@${getTotalFrames(duration, fps)} frames)`,
    `- **Cutting Pace**: ${cpm} cuts/min · avg shot ${avgLen}s · ${blueprint.audio.bpm} BPM (${blueprint.audio.musicalKey})`,
    '',
    '## Cuts, Transitions & Keyframes (@frame)',
    '',
  ];

  for (const shot of shots) {
    const startFrame = Math.round(shot.startSec * fps);
    const midSec = Number(((shot.startSec + shot.endSec) / 2).toFixed(2));
    const midFrame = Math.round(midSec * fps);
    const endFrame = Math.round(shot.endSec * fps);
    const transition = shot.transitionType ?? 'hard_cut';
    lines.push(
      `- **Shot ${String(shot.index).padStart(2, '0')} (${shot.title})**: ${shot.startSec.toFixed(2)}s@${startFrame} → ${shot.endSec.toFixed(2)}s@${endFrame} · transition: \`${transition}\``
    );
    lines.push(
      `  - keyframes: \`${shot.startSec.toFixed(2)}s@${startFrame}\` (first_frame / element_in) · \`${midSec.toFixed(2)}s@${midFrame}\` (peak_motion / verify_still) · \`${shot.endSec.toFixed(2)}s@${endFrame}\` (cut_out)`
    );
  }

  return lines.join('\n') + '\n';
}

export function serializeRemakeMd(blueprint: VideoBlueprint, engineLabel = 'HyperFrames / Remotion'): string {
  const shots = normalizeShots(blueprint.shots);
  const codeShots = shots.filter((s) => s.shotClass === 'coded-motion');
  const screenShots = shots.filter((s) => s.shotClass === 'screen-recording');
  const aiShots = shots.filter((s) => s.shotClass === 'ai-generated' || s.shotClass === '3d-render');
  const liveShots = shots.filter((s) => s.shotClass === 'live-action');

  return [
    `# video/remake.md — Two-Part Remake Plan (${blueprint.title})`,
    '',
    '## Step-by-Step Remake Checklist',
    '',
    `1. **Lock Rhythm & Tokens**: Read \`video/rhythm.md\` (@frame cuts) and lock palette \`${blueprint.visualStyle.backgroundHex}\` / \`${blueprint.visualStyle.foregroundHex}\` / \`${blueprint.visualStyle.accentHex}\`.`,
    codeShots.length > 0
      ? `2. **Code Compositing (${codeShots.length} shots)**: Rebuild shots ${codeShots.map((s) => `#${s.index}`).join(', ')} in **${engineLabel}** using exact \`@frame\` timings (do not copy source pixels).`
      : '2. **Code Compositing**: Add caption/title overlay layer in Remotion or HyperFrames.',
    screenShots.length > 0
      ? `3. **Supply Real Screen Captures (${screenShots.length} shots)**: Record fresh UI clips for shots ${screenShots.map((s) => `#${s.index}`).join(', ')} and register them in \`remake/mine.json\`.`
      : '3. **Real Materials**: No screen recordings required.',
    aiShots.length > 0
      ? `4. **AI / 3D Generation Units (${aiShots.length} shots)**: Batch shots ${aiShots.map((s) => `#${s.index}`).join(', ')} via \`rea-video plan out/ref\` + \`capsule-cinema\` or rebuild in Three.js/Blender.`
      : '4. **AI Generation Units**: None needed — 100% deterministic code & assets.',
    liveShots.length > 0
      ? `5. **Live Shooting Schedule (${liveShots.length} shots)**: Film shots ${liveShots.map((s) => `#${s.index}`).join(', ')} matching camera motion and color grade.`
      : '5. **Audio & Assembly**: Mux separated stems (\`stems/vocals.wav\`, \`stems/music.wav\`, \`sfx/\`) at -14 LUFS via \`rea-video assemble\`.',
    '',
    '## `remake/intent.yaml` (Swap Template)',
    '',
    '```yaml',
    'model: minimax-h3        # or seedance-2.5 / kling / veo',
    'generate: ai             # ai: generate AI shots only | all: regenerate full timeline',
    'swaps:',
    `  - from: "${blueprint.title} original subject"`,
    '    to: "Your new product or brand subject"',
    'adapt: []                # list physical action adaptations if swapped subject differs',
    '```',
    '',
    '## Optional Remake Tooling (from `rea-video`)',
    '',
    '- **Code Rebuild (HyperFrames / Remotion)**: Best for coded-motion, kinetic type, UI demos, and data charts.',
    '- **capsule-cinema**: Open-source local AI generation runner integrated with `rea-video remake-plan` / `remake-run`.',
    '- **Do It Yourself**: Film or capture real assets and splice back onto the original timeline via `rea-video assemble`.',
    '',
  ].join('\n');
}

function formatSrtTimestamp(sec: number): string {
  const totalMs = Math.max(0, Math.round(sec * 1000));
  const hours = Math.floor(totalMs / 3600000);
  const mins = Math.floor((totalMs % 3600000) / 60000);
  const secs = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function serializeCaptionsSrt(blueprint: VideoBlueprint): string {
  const shots = normalizeShots(blueprint.shots);
  return shots
    .map((shot, idx) => {
      const text = shot.onScreenText?.trim() || shot.title;
      return `${idx + 1}\n${formatSrtTimestamp(shot.startSec)} --> ${formatSrtTimestamp(shot.endSec)}\n${text}\n`;
    })
    .join('\n');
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
