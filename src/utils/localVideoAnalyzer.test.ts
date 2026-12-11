import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SKILL_CONFIG, PRESET_BLUEPRINTS } from '../data/presets';
import {
  buildByoAgentPrompt,
  buildInstantLocalAgentRun,
  buildLocalVideoBlueprint,
  computeFrameDifference,
  detectShotBoundaries,
  extractPaletteFromPixels,
  normalizeLocalEndpointUrl,
  type SampledFrameData,
} from './localVideoAnalyzer';

test('computeFrameDifference measures zero for identical frames and 1.0 for black vs white', () => {
  const black = new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 255]);
  const white = new Uint8ClampedArray([255, 255, 255, 255, 255, 255, 255, 255]);
  assert.equal(computeFrameDifference(black, black), 0);
  assert.equal(computeFrameDifference(black, white), 1);
});

test('extractPaletteFromPixels detects dominant background, contrasting text, and vibrant accent', () => {
  // 8 dark navy pixels + 2 bright emerald pixels
  const rgba = new Uint8ClampedArray([
    15, 23, 42, 255,
    15, 23, 42, 255,
    15, 23, 42, 255,
    15, 23, 42, 255,
    15, 23, 42, 255,
    15, 23, 42, 255,
    15, 23, 42, 255,
    15, 23, 42, 255,
    27, 180, 96, 255,
    27, 180, 96, 255,
  ]);
  const palette = extractPaletteFromPixels(rgba);
  assert.equal(palette.backgroundHex, '#0F172A');
  assert.equal(palette.foregroundHex, '#F8FAFC');
  assert.equal(palette.accentHex, '#1BB460');
});

test('detectShotBoundaries splits on real frame-diff spikes and produces contiguous blueprint', () => {
  const frames: SampledFrameData[] = [
    { timeSec: 0, diffFromPrev: 0, avgLuma: 0.2, backgroundHex: '#0F172A', foregroundHex: '#F8FAFC', accentHex: '#1B7D52' },
    { timeSec: 1.5, diffFromPrev: 0.04, avgLuma: 0.2, backgroundHex: '#0F172A', foregroundHex: '#F8FAFC', accentHex: '#1B7D52' },
    { timeSec: 3.0, diffFromPrev: 0.42, avgLuma: 0.85, backgroundHex: '#F6DCAA', foregroundHex: '#0A0D12', accentHex: '#EE6C4D' },
    { timeSec: 4.5, diffFromPrev: 0.05, avgLuma: 0.84, backgroundHex: '#F6DCAA', foregroundHex: '#0A0D12', accentHex: '#EE6C4D' },
  ];
  const segments = detectShotBoundaries(frames, 6.0);
  assert.equal(segments.length, 2);
  assert.equal(segments[0].startSec, 0);
  assert.equal(segments[0].endSec, 3.0);
  assert.equal(segments[1].startSec, 3.0);
  assert.equal(segments[1].endSec, 6.0);

  const blueprint = buildLocalVideoBlueprint(frames, {
    fileName: 'product_clip.mp4',
    durationSec: 6.0,
    width: 1080,
    height: 1920,
  });
  assert.equal(blueprint.aspectRatio, '9:16');
  assert.equal(blueprint.shots.length, 2);
  assert.equal(blueprint.visualStyle.backgroundHex, '#0F172A');
});

test('normalizeLocalEndpointUrl validates http/https endpoints and blocks invalid protocols', () => {
  assert.equal(normalizeLocalEndpointUrl('http://localhost:11434/').url, 'http://localhost:11434');
  assert.ok(normalizeLocalEndpointUrl('javascript:alert(1)').error);
  assert.ok(normalizeLocalEndpointUrl('').error);
});

test('buildByoAgentPrompt and buildInstantLocalAgentRun emit valid user-owned artifacts', () => {
  const prompt = buildByoAgentPrompt({
    fileName: 'reel.mp4',
    durationSec: 9.5,
    width: 1080,
    height: 1920,
  });
  assert.ok(prompt.includes('source_file: "reel.mp4"'));
  assert.ok(prompt.includes('aspect_ratio: "9:16"'));

  const run = buildInstantLocalAgentRun(
    PRESET_BLUEPRINTS[0],
    DEFAULT_SKILL_CONFIG,
    'exact',
    ''
  );
  assert.equal(run.modelUsed, 'browser-local');
  assert.ok(run.previewHtml.includes('<!doctype html>'));
  assert.ok(run.generatedCode.length > 50);
});
