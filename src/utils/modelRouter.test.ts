import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatGeminiApiError,
  isTransientModelError,
  normalizeCustomModelId,
  parseApiResponsePayload,
  parseJsonObjectSafely,
  resolveModelCandidates,
} from './modelRouter';

test('resolveModelCandidates defaults to Auto Flash Lite -> Hydrogen fallback chain', () => {
  const auto = resolveModelCandidates('auto');
  assert.deepEqual(auto.candidates, ['gemini-3.5-flash-lite', 'gemini-4-hydrogen']);
  assert.equal(auto.error, undefined);

  const hydrogen = resolveModelCandidates('gemini-4-hydrogen');
  assert.deepEqual(hydrogen.candidates, ['gemini-4-hydrogen', 'gemini-3.5-flash-lite']);
});

test('resolveModelCandidates validates custom models and blocks deprecated IDs', () => {
  assert.equal(normalizeCustomModelId(' models/gemini-3.5-flash-lite '), 'gemini-3.5-flash-lite');

  const valid = resolveModelCandidates('custom', 'models/gemini-3.5-flash-lite');
  assert.deepEqual(valid.candidates, ['gemini-3.5-flash-lite']);
  assert.equal(valid.error, undefined);

  const empty = resolveModelCandidates('custom', '   ');
  assert.equal(empty.candidates.length, 0);
  assert.ok(empty.error?.includes('Enter a custom model ID'));

  const deprecated = resolveModelCandidates('custom', 'gemini-2.0-flash');
  assert.equal(deprecated.candidates.length, 0);
  assert.ok(deprecated.error?.includes('deprecated'));
});

test('isTransientModelError and formatGeminiApiError classify 503 UNAVAILABLE cleanly', () => {
  const err503 = new Error(
    '{"error":{"code":503,"message":"This model is currently experiencing high demand.","status":"UNAVAILABLE"}}'
  );
  assert.equal(isTransientModelError(err503), true);

  const formatted = formatGeminiApiError(err503, ['gemini-3.5-flash-lite', 'gemini-4-hydrogen']);
  assert.equal(formatted.status, 503);
  assert.equal(formatted.retryable, true);
  assert.ok(formatted.message.includes('gemini-3.5-flash-lite → gemini-4-hydrogen'));
});

test('parseJsonObjectSafely handles raw JSON, markdown fences, and leading prose', () => {
  assert.deepEqual(parseJsonObjectSafely('{"title":"Demo"}'), { title: 'Demo' });
  assert.deepEqual(parseJsonObjectSafely('```json\n{"shots":[1,2]}\n```'), { shots: [1, 2] });
  assert.deepEqual(parseJsonObjectSafely('Here is the result:\n{"ok":true}\nThanks!'), {
    ok: true,
  });
  assert.throws(() => parseJsonObjectSafely('<!DOCTYPE html><html>Error</html>'), /malformed JSON/);
});

test('parseApiResponsePayload handles HTML proxy errors without throwing SyntaxError', () => {
  const html413 = parseApiResponsePayload(413, false, '<html><body>413 Request Entity Too Large</body></html>');
  assert.equal(html413.ok, false);
  if (!html413.ok) {
    assert.ok(html413.error.includes('too large'));
    assert.equal(html413.retryable, false);
  }

  const html504 = parseApiResponsePayload(504, false, '<!DOCTYPE html><html>Gateway Timeout</html>');
  assert.equal(html504.ok, false);
  if (!html504.ok) {
    assert.ok(html504.error.includes('504'));
    assert.equal(html504.retryable, true);
  }

  const valid = parseApiResponsePayload<{ modelUsed: string }>(
    200,
    true,
    '{"modelUsed":"gemini-3.5-flash-lite"}'
  );
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.data.modelUsed, 'gemini-3.5-flash-lite');
  }
});
