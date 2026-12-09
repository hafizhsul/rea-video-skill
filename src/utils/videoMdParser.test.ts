import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESET_BLUEPRINTS } from '../data/presets';
import {
  calculateBlueprintStats,
  formatTimecode,
  parseTimecode,
  parseVideoMd,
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
