import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESET_BLUEPRINTS } from '../data/presets';
import {
  calculateBlueprintStats,
  computeMadeMix,
  formatTimecode,
  parseTimecode,
  parseVideoMd,
  serializeCaptionsSrt,
  serializeRhythmMd,
  serializeTimelineMd,
  serializeVideoMd,
} from './videoMdParser';

test('formatTimecode and parseTimecode round-trip accurately', () => {
  assert.equal(formatTimecode(0), '00:00.0');
  assert.equal(formatTimecode(4.5), '00:04.5');
  assert.equal(formatTimecode(72.3), '01:12.3');
  assert.equal(parseTimecode('00:04.5'), 4.5);
  assert.equal(parseTimecode('01:12.3'), 72.3);
  assert.equal(parseTimecode('18.5s'), 18.5);
  assert.equal(parseTimecode('invalid'), null);
});

test('serializeVideoMd and parseVideoMd preserve shots and timings', () => {
  const original = PRESET_BLUEPRINTS[0];
  const markdown = serializeVideoMd(original);

  assert.match(markdown, /spec: "VIDEO\.md\/1\.0"/);
  assert.match(markdown, /made_mix:/);
  assert.match(markdown, /title: "SaaS Product Launch Teaser"/);
  assert.match(markdown, /### Shot 01 \| 00:00\.0 - 00:04\.0 \| Kinetic Title Hook/);

  const { blueprint, error } = parseVideoMd(markdown);
  assert.equal(error, null);
  assert.ok(blueprint);
  assert.equal(blueprint.title, original.title);
  assert.equal(blueprint.shots.length, original.shots.length);
  assert.equal(blueprint.shots[1].startSec, 4);
  assert.equal(blueprint.shots[1].endSec, 10.5);
  assert.equal(blueprint.shots[1].shotClass, 'screen-recording');
});

test('parseVideoMd returns descriptive error when malformed', () => {
  const emptyResult = parseVideoMd('   ');
  assert.equal(emptyResult.blueprint, null);
  assert.ok(emptyResult.error);

  const invalidHeader = parseVideoMd('# Random Document\nNo shots here');
  assert.equal(invalidHeader.blueprint, null);
  assert.match(invalidHeader.error ?? '', /No valid shot headers found/);
});

test('calculateBlueprintStats computes total duration and frame budget', () => {
  const stats = calculateBlueprintStats(PRESET_BLUEPRINTS[0], 30);
  assert.equal(stats.shotCount, 5);
  assert.equal(stats.durationSec, 24);
  assert.equal(stats.totalFrames, 720);
  assert.equal(stats.byClass['coded-motion'], 3);
});

test('rea-video layered serializers compute made_mix, @frame rhythm, timeline, and SRT captions', () => {
  const bp = PRESET_BLUEPRINTS[0];
  const mix = computeMadeMix(bp);
  assert.equal(mix[0].label, 'code_render');
  assert.ok(mix.reduce((sum, item) => sum + item.percent, 0) >= 99);

  const rhythm = serializeRhythmMd(bp, 60);
  assert.match(rhythm, /0\.00s@0 → 4\.00s@240/);

  const timeline = serializeTimelineMd(bp);
  assert.match(timeline, /\| # \| time \| frames \| seen \|/);

  const srt = serializeCaptionsSrt(bp);
  assert.match(srt, /00:00:00,000 --> 00:00:04,000/);
  assert.match(srt, /Ship video pipelines like code\./);
});
