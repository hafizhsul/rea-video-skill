import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SKILL_CONFIG, PRESET_BLUEPRINTS } from '../data/presets';
import {
  generateSkillBundle,
  getAgentInvocationPrompt,
  getInstallCommand,
  sanitizeSkillSlug,
  validateSkillConfig,
} from './skillGenerator';

test('sanitizeSkillSlug produces clean kebab-case slugs', () => {
  assert.equal(sanitizeSkillSlug('Rea Video Remotion!'), 'rea-video-remotion');
  assert.equal(sanitizeSkillSlug('  ---my__skill---  '), 'my-skill');
});

test('validateSkillConfig catches invalid name, short description, and empty stages', () => {
  const validErrors = validateSkillConfig(DEFAULT_SKILL_CONFIG);
  assert.equal(validErrors.length, 0);

  const invalidErrors = validateSkillConfig({
    ...DEFAULT_SKILL_CONFIG,
    skillName: 'a',
    description: 'short',
    stages: {
      runReaVideoSplit: false,
      parseVideoMdSchema: false,
      generateEngineCode: false,
      verifyPreviewFrames: false,
      muxSeparatedAudio: false,
    },
  });
  assert.equal(invalidErrors.length, 3);
});

test('generateSkillBundle emits full layered rea-video package and switches templates correctly', () => {
  const bp = PRESET_BLUEPRINTS[0];

  const remotionFiles = generateSkillBundle(bp, { ...DEFAULT_SKILL_CONFIG, engine: 'remotion' });
  const remotionPaths = remotionFiles.map((f) => f.path);
  assert.deepEqual(remotionPaths, [
    'SKILL.md',
    'VIDEO.md',
    'video/timeline.md',
    'video/rhythm.md',
    'video/remake.md',
    'packaging/captions.srt',
    'scripts/run-pipeline.sh',
    'templates/Composition.tsx',
    'references/shot-schema.json',
    'report.html',
  ]);
  const skillMd = remotionFiles.find((f) => f.path === 'SKILL.md')!;
  const remotionComp = remotionFiles.find((f) => f.path === 'templates/Composition.tsx')!;
  const reportHtml = remotionFiles.find((f) => f.path === 'report.html')!;
  assert.match(skillMd.content, /## 100% Recreation Fidelity Tokens/);
  assert.match(skillMd.content, /rea-video decompose/);
  assert.match(skillMd.content, /Ship video pipelines like code\./);
  assert.match(remotionComp.content, /<Sequence key=\{shot\.id\}/);
  assert.match(remotionComp.content, /durationInFrames=\{720\}/);
  assert.match(reportHtml.content, /rea-video Two-Part Report/);

  const hyperFiles = generateSkillBundle(bp, { ...DEFAULT_SKILL_CONFIG, engine: 'hyperframes' });
  const hyperPaths = hyperFiles.map((f) => f.path);
  assert.deepEqual(hyperPaths, [
    'SKILL.md',
    'VIDEO.md',
    'video/timeline.md',
    'video/rhythm.md',
    'video/remake.md',
    'packaging/captions.srt',
    'scripts/run-pipeline.sh',
    'templates/index.html',
    'references/shot-schema.json',
    'report.html',
  ]);
  const hyperHtml = hyperFiles.find((f) => f.path === 'templates/index.html')!;
  assert.match(hyperHtml.content, /data-start="0\.00"/);
  assert.match(hyperHtml.content, /data-duration="4\.00"/);
  assert.match(hyperHtml.content, /__HYPERFRAMES_SEEK__/);

  const hybridFiles = generateSkillBundle(bp, { ...DEFAULT_SKILL_CONFIG, engine: 'hybrid' });
  assert.equal(hybridFiles.length, 11);
});

test('getInstallCommand and invocation prompt map Antigravity and other runtimes accurately', () => {
  assert.match(
    getInstallCommand({ ...DEFAULT_SKILL_CONFIG, runtime: 'antigravity' }),
    /\.agent\/skills\/rea-video-exact-recreator/
  );
  assert.match(
    getInstallCommand({ ...DEFAULT_SKILL_CONFIG, runtime: 'claude-code' }),
    /\.claude\/skills\/rea-video-exact-recreator/
  );
  assert.match(
    getInstallCommand({ ...DEFAULT_SKILL_CONFIG, runtime: 'codex' }),
    /\.agents\/skills\/rea-video-exact-recreator/
  );
  assert.match(
    getInstallCommand({ ...DEFAULT_SKILL_CONFIG, runtime: 'cursor' }),
    /\.cursor\/skills\/rea-video-exact-recreator/
  );
  assert.match(
    getAgentInvocationPrompt(PRESET_BLUEPRINTS[0], DEFAULT_SKILL_CONFIG),
    /\.agent\/skills\/rea-video-exact-recreator\/SKILL\.md/
  );
});
