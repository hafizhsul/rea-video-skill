import type {
  AgentRuntime,
  AspectPreset,
  GeneratedSkillFile,
  SkillConfig,
  VideoBlueprint,
} from '../types/reavideo';
import {
  computeMadeMix,
  formatTimecode,
  getBlueprintDuration,
  getBlueprintVerdict,
  getRealAssetsNeeded,
  getTotalFrames,
  normalizeShots,
  serializeCaptionsSrt,
  serializeRemakeMd,
  serializeRhythmMd,
  serializeTimelineMd,
  serializeVideoMd,
} from './videoMdParser';

export function parseResolution(resolution: AspectPreset): { width: number; height: number } {
  const [w, h] = resolution.split('x').map(Number);
  return { width: w || 1920, height: h || 1080 };
}

export function sanitizeSkillSlug(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '');
}

export function validateSkillConfig(config: SkillConfig): string[] {
  const errors: string[] = [];
  const slug = sanitizeSkillSlug(config.skillName);
  if (!slug || slug.length < 3) {
    errors.push('Skill name must be at least 3 characters (lowercase letters, numbers, hyphens).');
  }
  if (!config.description.trim() || config.description.trim().length < 15) {
    errors.push('Skill description should clearly state what the agent does (at least 15 characters).');
  }
  const anyStageEnabled = Object.values(config.stages).some(Boolean);
  if (!anyStageEnabled) {
    errors.push('Enable at least one automation pipeline stage.');
  }
  return errors;
}

export function getInstallDirectory(runtime: AgentRuntime, skillName: string): string {
  const slug = sanitizeSkillSlug(skillName) || 'rea-video-skill';
  switch (runtime) {
    case 'antigravity':
      return `.agent/skills/${slug}`;
    case 'claude-code':
      return `.claude/skills/${slug}`;
    case 'codex':
      return `.agents/skills/${slug}`;
    case 'cursor':
      return `.cursor/skills/${slug}`;
    case 'universal':
    default:
      return `skills/${slug}`;
  }
}

export function getInstallCommand(config: SkillConfig): string {
  const slug = sanitizeSkillSlug(config.skillName) || 'rea-video-skill';
  const targetDir = getInstallDirectory(config.runtime, slug);
  return `mkdir -p ${targetDir} && unzip ${slug}.zip -d ${targetDir}`;
}

export function getAgentInvocationPrompt(blueprint: VideoBlueprint, config: SkillConfig): string {
  const slug = sanitizeSkillSlug(config.skillName) || 'rea-video-skill';
  const dir = getInstallDirectory(config.runtime, slug);
  const engineName =
    config.engine === 'hyperframes'
      ? 'HyperFrames (templates/index.html)'
      : config.engine === 'remotion'
        ? 'Remotion (templates/Composition.tsx)'
        : 'Hybrid Remotion + HyperFrames';

  return `Use the installed skill at ${dir}/SKILL.md to recreate "${blueprint.title}" with 100% visual, color, typography, and frame-timing fidelity in ${engineName}. Match every shot cut in references/shot-schema.json, verify mid-shot keyframes, and render out/final.mp4.`;
}

function buildSkillMarkdown(blueprint: VideoBlueprint, config: SkillConfig): string {
  const slug = sanitizeSkillSlug(config.skillName) || 'rea-video-skill';
  const { width, height } = parseResolution(config.resolution);
  const durationSec = getBlueprintDuration(blueprint);
  const totalFrames = getTotalFrames(durationSec, config.fps);
  const shots = normalizeShots(blueprint.shots);

  const engineLabel =
    config.engine === 'remotion'
      ? 'Remotion (React + TypeScript)'
      : config.engine === 'hyperframes'
        ? 'HyperFrames (HTML + CSS + GSAP)'
        : 'Hybrid Auto-Router (Remotion + HyperFrames)';

  const enabledSteps: string[] = [];
  let stepNum = 1;
  if (config.stages.runReaVideoSplit) {
    enabledSteps.push(
      `${stepNum++}. **Decompose & Review Source Video**: Run \`rea-video decompose <input.mp4> -o out/ref --vlm --lang en\` followed by \`rea-video summary out/ref/breakdown.json\`. For any low-confidence shot flagged \`review\`, visually inspect \`shots/shot_XXX.jpg\` and merge corrections with \`rea-video apply-review out/ref --by agent\`.`
    );
  }
  if (config.stages.parseVideoMdSchema) {
    enabledSteps.push(
      `${stepNum++}. **Read Layered VIDEO.md Package**: Read \`VIDEO.md\` (card + verdict + map) first, then \`video/rhythm.md\` (exact \`@frame\` cut points across \`${totalFrames} frames @ ${config.fps} fps\`) and \`references/shot-schema.json\` without dumping raw \`breakdown.json\`.`
    );
  }
  if (config.stages.generateEngineCode) {
    const templateRef =
      config.engine === 'hyperframes'
        ? '`templates/index.html`'
        : config.engine === 'remotion'
          ? '`templates/Composition.tsx`'
          : '`templates/Composition.tsx` and `templates/index.html`';
    enabledSteps.push(
      `${stepNum++}. **Rebuild Shots by Production Route**: Author ${templateRef} using exact \`@frame\` timings from \`video/rhythm.md\` (never rounded seconds, never copy source pixels). Keep real screen captures / live footage listed in \`VIDEO.md\` as supplied assets in \`remake/mine.json\`.`
    );
  }
  if (config.stages.verifyPreviewFrames) {
    enabledSteps.push(
      `${stepNum++}. **Inspect Verification Stills**: Render mid-shot verification PNGs at each \`@frame\` midpoint and compare palette, typography, and layout against the reference frames.`
    );
  }
  if (config.stages.muxSeparatedAudio) {
    enabledSteps.push(
      `${stepNum++}. **Assemble & Mux Stems**: Execute \`bash scripts/run-pipeline.sh\` (or \`rea-video assemble out/ref/breakdown.json out/ref/remake/results.json --overlays\`) to encode \`${width}x${height}\` H.264 video with \`stems/vocals.wav\`, \`stems/music.wav\`, and \`sfx/\` normalized to -14 LUFS.`
    );
  }

  const shotRows = shots
    .map((shot) => {
      const startFrame = Math.round(shot.startSec * config.fps);
      const durationFrames = Math.max(1, Math.round((shot.endSec - shot.startSec) * config.fps));
      const routedEngine = config.engine === 'hybrid' ? shot.recommendedEngine : config.engine;
      const safeText = shot.onScreenText.replace(/\|/g, '/');
      return `| ${String(shot.index).padStart(2, '0')} | ${shot.title} | ${formatTimecode(shot.startSec)}–${formatTimecode(shot.endSec)} | ${startFrame} (+${durationFrames}f) | ${shot.shotClass} | ${safeText} | ${routedEngine} |`;
    })
    .join('\n');

  const engineRules =
    config.engine === 'hyperframes'
      ? [
          '## HyperFrames Authoring Rules',
          '',
          '- Build every scene inside `templates/index.html` with explicit `data-start` and `data-duration` attributes matching `shot-schema.json`.',
          '- Drive all animations with deterministic, paused GSAP timelines scrubbed via `window.__HYPERFRAMES_SEEK__(timeSec)`.',
          '- Preserve the exact hex tokens and on-screen copy from the 100% Recreation Fidelity section below.',
          `- Render via CLI: \`npx hyperframes render templates/index.html --width ${width} --height ${height} --fps ${config.fps} -o out/video.mp4\`.`,
        ].join('\n')
      : config.engine === 'remotion'
        ? [
            '## Remotion Authoring Rules',
            '',
            '- Wrap every `VIDEO.md` shot in `<Sequence from={startFrame} durationInFrames={durationFrames}>` so local `useCurrentFrame()` always begins at `0`.',
            '- Derive all motion strictly from `useCurrentFrame()`, `interpolate()`, and `spring()`—never rely on CSS transitions or `setTimeout`.',
            '- Expose palette, typography, and per-shot text as typed props with defaults locked to the extracted reference video values.',
            `- Render via CLI: \`npx remotion render src/index.ts MainComp out/video.mp4 --width=${width} --height=${height} --fps=${config.fps}\`.`,
          ].join('\n')
        : [
            '## Hybrid Engine Routing Rules',
            '',
            '- Route data tables and complex React UI mockups to **Remotion** (`templates/Composition.tsx`).',
            '- Route kinetic typography hooks and GSAP motion cards to **HyperFrames** (`templates/index.html`).',
            '- Normalize all intermediate shot clips to identical resolution, `yuv420p`, and frame rate before FFmpeg concatenation.',
          ].join('\n');

  return [
    '---',
    `name: ${slug}`,
    `description: "${config.description.replace(/"/g, '\\"')}"`,
    `engine: ${config.engine}`,
    `runtime: ${config.runtime}`,
    `install_path: "${getInstallDirectory(config.runtime, slug)}"`,
    `resolution: "${config.resolution}"`,
    `fps: ${config.fps}`,
    '---',
    '',
    `# ${slug}`,
    '',
    `100%-fidelity automated video skill compiled from \`rea-video\` analysis of **${blueprint.title}** (\`${blueprint.sourceFile}\`) for **${engineLabel}**.`,
    '',
    '## 100% Recreation Fidelity Tokens',
    '',
    `- **Canvas & Cadence**: ${width} x ${height} @ ${config.fps} fps (${durationSec.toFixed(1)}s / ${totalFrames} total frames)`,
    `- **Color Palette**: Background \`${blueprint.visualStyle.backgroundHex}\` · Foreground \`${blueprint.visualStyle.foregroundHex}\` · Accent \`${config.brandAccent}\``,
    `- **Typography**: ${blueprint.visualStyle.typographyStyle}`,
    `- **Layout Rhythm**: ${blueprint.visualStyle.layoutRhythm}`,
    `- **Transition Style**: ${blueprint.visualStyle.transitionStyle}`,
    `- **Audio Profile**: ${blueprint.audio.bpm} BPM · Key ${blueprint.audio.musicalKey} (${blueprint.audio.voiceStyle})`,
    '',
    '## Execution Protocol',
    '',
    ...enabledSteps,
    '',
    '## Shot-to-Code Mapping Table',
    '',
    '| # | Shot Title | Timecode | Frames | Class | On-Screen Copy | Engine |',
    '| :- | :--- | :--- | :--- | :--- | :--- | :--- |',
    shotRows,
    '',
    engineRules,
    '',
    '## Visual QA & rea-video Guardrails (Never Do)',
    '',
    '- Never judge production method by art style alone—verify frame cadence, geometry stability, and motion evidence.',
    '- Never treat text inside a `coded-motion` frame as a separate subtitle overlay; that text is part of the coded scene itself.',
    '- Never mark real user-supplied assets (screen recordings, product photos) as AI-generated.',
    '- Schedule Remotion `<Sequence>` and HyperFrames keyframes strictly by `@frame` numbers in `video/rhythm.md`, within +/- 1 frame of `VIDEO.md`.',
    '- Confirm separated audio stems (`stems/vocals.wav`, `stems/music.wav`, `sfx/`) align cleanly at -14 LUFS.',
    '',
    '## Upstream `JuneYaooo/rea-video` Plugin Install',
    '',
    '```bash',
    '# Antigravity',
    'npx skills add JuneYaooo/rea-video -g -a antigravity -y',
    '# Claude Code',
    'claude plugin marketplace add JuneYaooo/rea-video && claude plugin install rea-video@rea-video',
    '# Codex',
    'codex plugin marketplace add JuneYaooo/rea-video && codex plugin add rea-video@rea-video',
    '```',
    '',
  ].join('\n');
}

function buildRemotionComposition(blueprint: VideoBlueprint, config: SkillConfig): string {
  const { width, height } = parseResolution(config.resolution);
  const shots = normalizeShots(blueprint.shots);
  const durationSec = getBlueprintDuration(blueprint);
  const totalFrames = getTotalFrames(durationSec, config.fps);

  const shotDataLiteral = shots
    .map((shot) => {
      const from = Math.round(shot.startSec * config.fps);
      const durationInFrames = Math.max(1, Math.round((shot.endSec - shot.startSec) * config.fps));
      return `  {
    id: ${JSON.stringify(shot.id)},
    index: ${shot.index},
    title: ${JSON.stringify(shot.title)},
    onScreenText: ${JSON.stringify(shot.onScreenText)},
    shotClass: ${JSON.stringify(shot.shotClass)},
    from: ${from},
    durationInFrames: ${durationInFrames},
    motionNote: ${JSON.stringify(shot.cameraMotion)},
    visualPrompt: ${JSON.stringify(shot.visualPrompt)},
  }`;
    })
    .join(',\n');

  return `import React from 'react';
import {
  AbsoluteFill,
  Composition,
  Sequence,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';

export interface ShotSpec {
  id: string;
  index: number;
  title: string;
  onScreenText: string;
  shotClass: string;
  from: number;
  durationInFrames: number;
  motionNote: string;
  visualPrompt: string;
}

export const VISUAL_TOKENS = {
  background: ${JSON.stringify(blueprint.visualStyle.backgroundHex)},
  foreground: ${JSON.stringify(blueprint.visualStyle.foregroundHex)},
  accent: ${JSON.stringify(config.brandAccent)},
};

export const BLUEPRINT_SHOTS: ShotSpec[] = [
${shotDataLiteral}
];

const ShotScene: React.FC<{ shot: ShotSpec; accent: string }> = ({ shot, accent }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({
    frame,
    fps,
    config: { damping: 20, stiffness: 160 },
  });

  const translateY = interpolate(enter, [0, 1], [36, 0]);
  const progress = interpolate(frame, [0, shot.durationInFrames], [0, 100], {
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill
      style={{
        backgroundColor: VISUAL_TOKENS.background,
        color: VISUAL_TOKENS.foreground,
        padding: 96,
        justifyContent: 'space-between',
        fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 22, opacity: 0.72 }}>
        <span>Shot {String(shot.index).padStart(2, '0')} · {shot.shotClass}</span>
        <span>{shot.durationInFrames} frames</span>
      </div>

      <div style={{ transform: \`translateY(\${translateY}px)\`, opacity: enter, maxWidth: 1200 }}>
        <h1 style={{ fontSize: 78, lineHeight: 1.05, fontWeight: 700, margin: 0 }}>
          {shot.onScreenText || shot.title}
        </h1>
        <p style={{ fontSize: 28, lineHeight: 1.5, opacity: 0.8, marginTop: 24 }}>
          {shot.visualPrompt}
        </p>
      </div>

      <div>
        <div style={{ fontSize: 20, opacity: 0.68, marginBottom: 14 }}>{shot.motionNote}</div>
        <div style={{ height: 6, width: '100%', backgroundColor: 'rgba(148,163,184,0.28)', overflow: 'hidden' }}>
          <div style={{ height: '100%', width: \`\${progress}%\`, backgroundColor: accent }} />
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const MainComposition: React.FC<{ accent?: string }> = ({
  accent = VISUAL_TOKENS.accent,
}) => {
  return (
    <AbsoluteFill style={{ backgroundColor: VISUAL_TOKENS.background }}>
      {BLUEPRINT_SHOTS.map((shot) => (
        <Sequence key={shot.id} from={shot.from} durationInFrames={shot.durationInFrames}>
          <ShotScene shot={shot} accent={accent} />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};

export const RemotionRoot: React.FC = () => (
  <Composition
    id="MainComp"
    component={MainComposition}
    durationInFrames={${totalFrames}}
    fps={${config.fps}}
    width={${width}}
    height={${height}}
  />
);
`;
}

function buildHyperFramesHtml(blueprint: VideoBlueprint, config: SkillConfig): string {
  const { width, height } = parseResolution(config.resolution);
  const shots = normalizeShots(blueprint.shots);
  const durationSec = getBlueprintDuration(blueprint);

  const sceneNodes = shots
    .map((shot) => {
      const duration = Math.max(0.5, Number((shot.endSec - shot.startSec).toFixed(2)));
      return `    <section
      class="scene"
      id="${shot.id}"
      data-start="${shot.startSec.toFixed(2)}"
      data-duration="${duration.toFixed(2)}"
      data-class="${shot.shotClass}"
    >
      <div class="meta">Shot ${String(shot.index).padStart(2, '0')} · ${formatTimecode(shot.startSec)}–${formatTimecode(shot.endSec)} · ${shot.shotClass}</div>
      <h1 class="headline">${shot.onScreenText || shot.title}</h1>
      <p class="prompt">${shot.visualPrompt}</p>
      <div class="motion-note">${shot.cameraMotion}</div>
      <div class="rule"><div class="rule-fill"></div></div>
    </section>`;
    })
    .join('\n\n');

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>${blueprint.title} — HyperFrames 1:1 Scene</title>
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.12.5/dist/gsap.min.js"></script>
    <style>
      * { box-sizing: border-box; margin: 0; padding: 0; }
      body {
        width: ${width}px;
        height: ${height}px;
        overflow: hidden;
        background: ${blueprint.visualStyle.backgroundHex};
        color: ${blueprint.visualStyle.foregroundHex};
        font-family: "Plus Jakarta Sans", system-ui, sans-serif;
      }
      .stage { position: relative; width: 100%; height: 100%; }
      .scene {
        position: absolute;
        inset: 0;
        padding: 88px;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        opacity: 0;
      }
      .meta { font-size: 20px; opacity: 0.72; font-family: "JetBrains Mono", monospace; }
      .headline { font-size: 74px; line-height: 1.05; letter-spacing: -0.025em; max-width: 1120px; }
      .prompt { font-size: 28px; line-height: 1.5; opacity: 0.82; max-width: 1040px; margin-top: 20px; }
      .motion-note { font-size: 20px; opacity: 0.68; }
      .rule { width: 100%; height: 6px; background: rgba(148,163,184,0.28); overflow: hidden; margin-top: 16px; }
      .rule-fill { width: 0%; height: 100%; background: ${config.brandAccent}; }
    </style>
  </head>
  <body data-fps="${config.fps}" data-duration="${durationSec.toFixed(2)}">
    <main class="stage">
${sceneNodes}
    </main>

    <script>
      const master = gsap.timeline({ paused: true });
      document.querySelectorAll('.scene').forEach((scene) => {
        const start = parseFloat(scene.dataset.start || '0');
        const duration = parseFloat(scene.dataset.duration || '3');
        const fill = scene.querySelector('.rule-fill');
        const headline = scene.querySelector('.headline');

        master.set(scene, { opacity: 1 }, start);
        master.fromTo(headline, { y: 32, opacity: 0 }, { y: 0, opacity: 1, duration: 0.45, ease: 'power3.out' }, start);
        master.fromTo(fill, { width: '0%' }, { width: '100%', duration, ease: 'none' }, start);
        master.set(scene, { opacity: 0 }, start + duration);
      });

      // Deterministic frame scrubber invoked by HyperFrames headless Chromium runner
      window.__HYPERFRAMES_SEEK__ = (timeSeconds) => {
        master.time(Math.max(0, Math.min(timeSeconds, ${durationSec.toFixed(2)})));
      };
    </script>
  </body>
</html>
`;
}

function buildPipelineScript(blueprint: VideoBlueprint, config: SkillConfig): string {
  const { width, height } = parseResolution(config.resolution);
  const slug = sanitizeSkillSlug(config.skillName) || 'rea-video-skill';
  const lines: string[] = [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    '',
    `# Automated rea-video -> ${config.engine} pipeline (${slug})`,
    'INPUT_VIDEO="${1:-./input/' + blueprint.sourceFile + '}"',
    'WORK_DIR="${2:-./workspace}"',
    'OUT_DIR="./out"',
    'mkdir -p "$WORK_DIR" "$OUT_DIR"',
    '',
  ];

  if (config.stages.runReaVideoSplit) {
    lines.push(
      'echo "[1/4] Running rea-video decompose & VIDEO.md validation..."',
      'rea-video decompose "$INPUT_VIDEO" -o "$WORK_DIR" --vlm --lang en',
      'rea-video summary "$WORK_DIR/breakdown.json"',
      'rea-video videomd "$WORK_DIR" --check || true',
      ''
    );
  }

  if (config.stages.verifyPreviewFrames) {
    if (config.engine === 'hyperframes') {
      lines.push(
        'echo "[2/4] Capturing verification still via HyperFrames..."',
        `npx hyperframes snapshot templates/index.html --time 2.0 --width ${width} --height ${height} -o "$OUT_DIR/verify-shot01.png"`,
        ''
      );
    } else {
      lines.push(
        'echo "[2/4] Capturing verification still via Remotion..."',
        `npx remotion still src/index.ts MainComp "$OUT_DIR/verify-shot01.png" --frame=${Math.round(config.fps * 2)}`,
        ''
      );
    }
  }

  if (config.stages.generateEngineCode) {
    if (config.engine === 'hyperframes') {
      lines.push(
        'echo "[3/4] Rendering deterministic video with HyperFrames..."',
        `npx hyperframes render templates/index.html --width ${width} --height ${height} --fps ${config.fps} -o "$OUT_DIR/video_silent.mp4"`,
        ''
      );
    } else if (config.engine === 'remotion') {
      lines.push(
        'echo "[3/4] Rendering deterministic video with Remotion..."',
        `npx remotion render src/index.ts MainComp "$OUT_DIR/video_silent.mp4" --width=${width} --height=${height} --fps=${config.fps}`,
        ''
      );
    } else {
      lines.push(
        'echo "[3/4] Rendering hybrid Remotion + HyperFrames passes..."',
        `npx remotion render src/index.ts MainComp "$OUT_DIR/pass_remotion.mp4" --width=${width} --height=${height} --fps=${config.fps}`,
        `npx hyperframes render templates/index.html --width ${width} --height ${height} --fps ${config.fps} -o "$OUT_DIR/pass_hyperframes.mp4"`,
        'cp "$OUT_DIR/pass_remotion.mp4" "$OUT_DIR/video_silent.mp4"',
        ''
      );
    }
  }

  if (config.stages.muxSeparatedAudio) {
    lines.push(
      'echo "[4/4] Muxing separated audio stems and normalizing to -14 LUFS..."',
      'if [ -f "$WORK_DIR/stems/mix.wav" ]; then',
      '  ffmpeg -y -i "$OUT_DIR/video_silent.mp4" -i "$WORK_DIR/stems/mix.wav" \\',
      '    -c:v copy -c:a aac -af "loudnorm=I=-14:TP=-1.5:LRA=11" -shortest "$OUT_DIR/final.mp4"',
      'else',
      '  cp "$OUT_DIR/video_silent.mp4" "$OUT_DIR/final.mp4"',
      'fi',
      'echo "Done: $OUT_DIR/final.mp4"',
      ''
    );
  } else {
    lines.push('echo "Pipeline complete: $OUT_DIR/video_silent.mp4"', '');
  }

  return lines.join('\n');
}

function buildShotSchemaJson(blueprint: VideoBlueprint, config: SkillConfig): string {
  const { width, height } = parseResolution(config.resolution);
  const durationSec = getBlueprintDuration(blueprint);
  const shots = normalizeShots(blueprint.shots).map((shot) => ({
    index: shot.index,
    id: shot.id,
    title: shot.title,
    onScreenText: shot.onScreenText,
    startSec: shot.startSec,
    endSec: shot.endSec,
    startFrame: Math.round(shot.startSec * config.fps),
    durationInFrames: Math.max(1, Math.round((shot.endSec - shot.startSec) * config.fps)),
    shotClass: shot.shotClass,
    targetEngine: config.engine === 'hybrid' ? shot.recommendedEngine : config.engine,
    cameraMotion: shot.cameraMotion,
    visualPrompt: shot.visualPrompt,
    audio: {
      voice: shot.hasVoice,
      music: shot.hasMusic,
      sfx: shot.hasSfx,
      cue: shot.audioCue,
    },
  }));

  return JSON.stringify(
    {
      schemaVersion: '1.1.0',
      skillName: sanitizeSkillSlug(config.skillName) || 'rea-video-skill',
      sourceBlueprint: blueprint.title,
      sourceFile: blueprint.sourceFile,
      visualStyle: {
        ...blueprint.visualStyle,
        accentHex: config.brandAccent,
      },
      output: {
        engine: config.engine,
        runtime: config.runtime,
        installPath: getInstallDirectory(config.runtime, config.skillName),
        width,
        height,
        fps: config.fps,
        durationSec,
        totalFrames: getTotalFrames(durationSec, config.fps),
      },
      audioProfile: blueprint.audio,
      shots,
    },
    null,
    2
  );
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildReportHtml(blueprint: VideoBlueprint, config: SkillConfig): string {
  const duration = getBlueprintDuration(blueprint);
  const mix = computeMadeMix(blueprint);
  const verdict = getBlueprintVerdict(blueprint);
  const realAssets = getRealAssetsNeeded(blueprint);
  const shots = normalizeShots(blueprint.shots);

  const shotRows = shots
    .map((shot) => {
      const fStart = Math.round(shot.startSec * config.fps);
      const fEnd = Math.round(shot.endSec * config.fps);
      const confPct = Math.round((shot.confidence ?? 0.92) * 100);
      return `<tr>
        <td>#${String(shot.index).padStart(2, '0')}</td>
        <td class="mono">${formatTimecode(shot.startSec)}–${formatTimecode(shot.endSec)}<br><small>@${fStart}–@${fEnd}</small></td>
        <td><strong>${escapeHtml(shot.title)}</strong><br><small>${escapeHtml(shot.visualPrompt)}</small></td>
        <td>${escapeHtml(shot.onScreenText)}</td>
        <td>${escapeHtml(shot.shotClass)} (${confPct}%)</td>
        <td>${escapeHtml(shot.evidence ?? shot.cameraMotion)}</td>
        <td class="mono">${config.engine === 'hybrid' ? shot.recommendedEngine : config.engine}</td>
      </tr>`;
    })
    .join('\n');

  const mixBadges = mix
    .map(
      (m) =>
        `<span class="chip">${escapeHtml(m.label)}: <strong>${m.percent}%</strong> (${m.seconds}s)</span>`
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>rea-video Report — ${escapeHtml(blueprint.title)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #0a0d12; background: #f6fafe; margin: 0; padding: 36px 24px; }
    .wrap { max-width: 1040px; margin: 0 auto; background: #fff; border: 1px solid #dbe4ee; border-radius: 20px; padding: 32px; }
    h1 { margin: 0 0 8px; font-size: 28px; }
    h2 { margin: 28px 0 10px; font-size: 18px; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px; }
    .verdict { background: #f6dcaa; border-radius: 14px; padding: 14px 18px; font-weight: 600; margin: 16px 0; }
    .chips { display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0; }
    .chip { background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 999px; padding: 4px 12px; font-size: 12px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 12px; }
    th, td { border-bottom: 1px solid #e2e8f0; padding: 10px 8px; text-align: left; vertical-align: top; }
    th { background: #f8fafc; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: #475569; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
    .swatch { display: inline-block; width: 12px; height: 12px; border-radius: 999px; border: 1px solid rgba(0,0,0,0.2); vertical-align: middle; margin-right: 4px; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="mono" style="color:#1b7d52;font-weight:700;">rea-video Two-Part Report · VIDEO.md/1.0</div>
    <h1>${escapeHtml(blueprint.title)}</h1>
    <p style="color:#475569;margin-top:4px;">Source: <span class="mono">${escapeHtml(blueprint.sourceFile)}</span> · ${shots.length} shots · ${duration.toFixed(1)}s @ ${config.fps} fps · ${config.resolution}</p>
    <div class="verdict">${escapeHtml(verdict)}</div>
    <div class="chips">${mixBadges}</div>

    <h2>Part 1 · Breakdown &amp; Locked Visual Tokens</h2>
    <p>
      <span class="swatch" style="background:${blueprint.visualStyle.backgroundHex}"></span>BG <span class="mono">${blueprint.visualStyle.backgroundHex}</span> &nbsp;
      <span class="swatch" style="background:${blueprint.visualStyle.foregroundHex}"></span>FG <span class="mono">${blueprint.visualStyle.foregroundHex}</span> &nbsp;
      <span class="swatch" style="background:${config.brandAccent}"></span>Accent <span class="mono">${config.brandAccent}</span>
    </p>
    <p><strong>Typography:</strong> ${escapeHtml(blueprint.visualStyle.typographyStyle)}<br/><strong>Audio:</strong> ${blueprint.audio.bpm} BPM (${escapeHtml(blueprint.audio.musicalKey)}) · ${escapeHtml(blueprint.audio.voiceStyle)}</p>

    <h2>Shot-by-Shot Evidence Table</h2>
    <table>
      <thead><tr><th>#</th><th>Time / @Frame</th><th>Visual &amp; Prompt</th><th>On-Screen Text</th><th>Made~</th><th>Evidence / Motion</th><th>Route</th></tr></thead>
      <tbody>${shotRows}</tbody>
    </table>

    <h2>Part 2 · Remake Plan &amp; Real Assets to Supply</h2>
    <ul>${realAssets.map((a) => `<li>${escapeHtml(a)}</li>`).join('')}</ul>
    <p>Install this skill pack into <span class="mono">${escapeHtml(getInstallDirectory(config.runtime, config.skillName))}</span> and follow <span class="mono">video/rhythm.md</span> + <span class="mono">SKILL.md</span> to render <span class="mono">out/final.mp4</span>.</p>
  </div>
</body>
</html>
`;
}

export function generateSkillBundle(
  blueprint: VideoBlueprint,
  config: SkillConfig
): GeneratedSkillFile[] {
  const engineLabel =
    config.engine === 'remotion'
      ? 'Remotion'
      : config.engine === 'hyperframes'
        ? 'HyperFrames'
        : 'Hybrid Remotion + HyperFrames';

  const files: GeneratedSkillFile[] = [
    {
      path: 'SKILL.md',
      language: 'markdown',
      description: 'Authentic rea-video + code-render agent skill entrypoint with YAML frontmatter, @frame rules, and guardrails.',
      content: buildSkillMarkdown(blueprint, config),
    },
    {
      path: 'VIDEO.md',
      language: 'markdown',
      description: 'Layer 1–2 VIDEO.md card with made_mix, verdict, package map, visual tokens, and real assets list.',
      content: serializeVideoMd(blueprint),
    },
    {
      path: 'video/timeline.md',
      language: 'markdown',
      description: 'Layer 3 compact per-shot timeline (seen, camera, overlay, made~, remake, flag).',
      content: serializeTimelineMd(blueprint),
    },
    {
      path: 'video/rhythm.md',
      language: 'markdown',
      description: 'Layer 4 cutting pace, transition types, and exact @frame keyframe timings for code renderers.',
      content: serializeRhythmMd(blueprint, config.fps),
    },
    {
      path: 'video/remake.md',
      language: 'markdown',
      description: 'Part 2 remake plan split by shot route plus remake/intent.yaml swap template.',
      content: serializeRemakeMd(blueprint, engineLabel),
    },
    {
      path: 'packaging/captions.srt',
      language: 'markdown',
      description: 'Timed SRT subtitles/on-screen captions extracted from shot boundaries.',
      content: serializeCaptionsSrt(blueprint),
    },
    {
      path: 'scripts/run-pipeline.sh',
      language: 'bash',
      description: 'Automated shell workflow chaining rea-video decompose, headless render, and FFmpeg stem muxing.',
      content: buildPipelineScript(blueprint, config),
    },
  ];

  if (config.engine === 'remotion' || config.engine === 'hybrid') {
    files.push({
      path: 'templates/Composition.tsx',
      language: 'tsx',
      description: 'Frame-accurate Remotion React/TypeScript composition locked to VIDEO.md @frame timings.',
      content: buildRemotionComposition(blueprint, config),
    });
  }

  if (config.engine === 'hyperframes' || config.engine === 'hybrid') {
    files.push({
      path: 'templates/index.html',
      language: 'html',
      description: 'Standalone HyperFrames HTML/CSS/GSAP scene using data-start and data-duration.',
      content: buildHyperFramesHtml(blueprint, config),
    });
  }

  files.push(
    {
      path: 'references/shot-schema.json',
      language: 'json',
      description: 'Machine-readable manifest of visual tokens, shot timings, @frame offsets, and stem flags.',
      content: buildShotSchemaJson(blueprint, config),
    },
    {
      path: 'report.html',
      language: 'html',
      description: 'Human-readable two-part rea-video breakdown & remake report (open directly in browser or print to PDF).',
      content: buildReportHtml(blueprint, config),
    }
  );

  return files;
}
