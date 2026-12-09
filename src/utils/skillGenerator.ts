import type {
  AgentRuntime,
  AspectPreset,
  GeneratedSkillFile,
  SkillConfig,
  VideoBlueprint,
} from '../types/reavideo';
import {
  formatTimecode,
  getBlueprintDuration,
  getTotalFrames,
  normalizeShots,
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
      `${stepNum++}. **Deconstruct Source Video**: Run \`rea-video analyze <input.mp4> --out ./workspace\` to detect shot cuts, classify each segment, and separate \`voice\`, \`music\`, and \`sfx\` audio stems into \`VIDEO.md\`.`
    );
  }
  if (config.stages.parseVideoMdSchema) {
    enabledSteps.push(
      `${stepNum++}. **Lock 100% Timing & Visual Schema**: Load \`references/shot-schema.json\` to lock exact frame offsets (\`${totalFrames} frames @ ${config.fps} fps\`), extracted palette hex tokens, and on-screen copy.`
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
      `${stepNum++}. **Generate 1:1 Renderer Code**: Author ${templateRef} matching every shot's exact start/end frame, palette, typography, on-screen text, and camera motion.`
    );
  }
  if (config.stages.verifyPreviewFrames) {
    enabledSteps.push(
      `${stepNum++}. **Inspect Verification Stills**: Render one mid-shot PNG per scene and compare against the reference frames to eliminate layout drift, clipping, or color mismatch.`
    );
  }
  if (config.stages.muxSeparatedAudio) {
    enabledSteps.push(
      `${stepNum++}. **Encode & Mux Stems**: Execute \`bash scripts/run-pipeline.sh\` to encode \`${width}x${height}\` H.264 video and mux separated audio stems normalized to -14 LUFS.`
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
    '## Visual QA & 1:1 Match Checklist',
    '',
    '- Confirm total rendered frame count matches `VIDEO.md` duration within +/- 1 frame.',
    '- Verify background, foreground, and accent hex tokens match the reference frames exactly.',
    '- Verify every shot displays its transcribed `On-Screen Copy` with zero clipping or overflow.',
    '- Confirm separated audio stems (`voice`, `music`, `sfx`) align cleanly with shot boundaries at -14 LUFS.',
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
      'echo "[1/4] Running rea-video shot & audio stem analysis..."',
      'rea-video analyze "$INPUT_VIDEO" --out "$WORK_DIR"',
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

export function generateSkillBundle(
  blueprint: VideoBlueprint,
  config: SkillConfig
): GeneratedSkillFile[] {
  const files: GeneratedSkillFile[] = [
    {
      path: 'SKILL.md',
      language: 'markdown',
      description: '100%-fidelity agent skill entrypoint with YAML frontmatter, visual tokens, and shot table.',
      content: buildSkillMarkdown(blueprint, config),
    },
    {
      path: 'scripts/run-pipeline.sh',
      language: 'bash',
      description: 'Automated shell workflow chaining rea-video, headless render, and FFmpeg audio muxing.',
      content: buildPipelineScript(blueprint, config),
    },
  ];

  if (config.engine === 'remotion' || config.engine === 'hybrid') {
    files.push({
      path: 'templates/Composition.tsx',
      language: 'tsx',
      description: 'Frame-accurate Remotion React/TypeScript composition locked to VIDEO.md tokens.',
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

  files.push({
    path: 'references/shot-schema.json',
    language: 'json',
    description: 'Machine-readable manifest of visual tokens, shot timings, frame offsets, and stem flags.',
    content: buildShotSchemaJson(blueprint, config),
  });

  return files;
}
