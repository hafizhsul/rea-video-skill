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

test('generateSkillBundle emits 100% fidelity tokens and switches templates correctly', () => {
  const bp = PRESET_BLUEPRINTS[0];

  const remotionFiles = generateSkillBundle(bp, { ...DEFAULT_SKILL_CONFIG, engine: 'remotion' });
  const remotionPaths = remotionFiles.map((f) => f.path);
  assert.deepEqual(remotionPaths, [
    'SKILL.md',
    'scripts/run-pipeline.sh',
    'templates/Composition.tsx',
    'references/shot-schema.json',
  ]);
  assert.match(remotionFiles[0].content, /## 100% Recreation Fidelity Tokens/);
  assert.match(remotionFiles[0].content, /Ship video pipelines like code\./);
  assert.match(remotionFiles[2].content, /<Sequence key=\{shot\.id\}/);
  assert.match(remotionFiles[2].content, /durationInFrames=\{720\}/);

  const hyperFiles = generateSkillBundle(bp, { ...DEFAULT_SKILL_CONFIG, engine: 'hyperframes' });
  const hyperPaths = hyperFiles.map((f) => f.path);
  assert.deepEqual(hyperPaths, [
    'SKILL.md',
    'scripts/run-pipeline.sh',
    'templates/index.html',
    'references/shot-schema.json',
  ]);
  assert.match(hyperFiles[2].content, /data-start="0\.00"/);
  assert.match(hyperFiles[2].content, /data-duration="4\.00"/);
  assert.match(hyperFiles[2].content, /__HYPERFRAMES_SEEK__/);

  const hybridFiles = generateSkillBundle(bp, { ...DEFAULT_SKILL_CONFIG, engine: 'hybrid' });
  assert.equal(hybridFiles.length, 5);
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
