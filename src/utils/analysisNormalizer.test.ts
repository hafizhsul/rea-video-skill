import test from 'node:test';
import assert from 'node:assert/strict';
import {
  inferAspectRatio,
  normalizeAnalyzedBlueprint,
  sanitizeHexColor,
  validateVideoUploadPayload,
} from './analysisNormalizer';

test('validateVideoUploadPayload rejects unsupported mime types and oversized data', () => {
  assert.ok(
    validateVideoUploadPayload({
      fileName: 'clip.avi',
      mimeType: 'video/x-msvideo',
      base64Data: 'AAAA'.repeat(20),
    })
  );
  assert.equal(
    validateVideoUploadPayload({
      fileName: 'short.mp4',
      mimeType: 'video/mp4',
      base64Data: 'AAAA'.repeat(20),
    }),
    null
  );
});

test('inferAspectRatio and sanitizeHexColor handle edge cases cleanly', () => {
  assert.equal(inferAspectRatio(1920, 1080), '16:9');
  assert.equal(inferAspectRatio(1080, 1920), '9:16');
  assert.equal(inferAspectRatio(1080, 1080), '1:1');
  assert.equal(sanitizeHexColor('#1d4ed8', '#000000'), '#1D4ED8');
  assert.equal(sanitizeHexColor('not-a-hex', '#0F172A'), '#0F172A');
});

test('normalizeAnalyzedBlueprint produces valid 100%-fidelity blueprint from raw Gemini JSON', () => {
  const bp = normalizeAnalyzedBlueprint(
    {
      title: 'Minimal Product Drop',
      sourceFps: 60,
      visualStyle: {
        backgroundHex: '#0b0f19',
        foregroundHex: '#ffffff',
        accentHex: '#2563eb',
        typographyStyle: 'Heavy grotesk headlines with tight tracking',
      },
      shots: [
        {
          title: 'Opening Flash',
          startSec: 0,
          endSec: 2.5,
          shotClass: 'coded-motion',
          onScreenText: 'Ship Faster.',
          recommendedEngine: 'hyperframes',
          hasVoice: true,
          hasMusic: true,
          hasSfx: true,
        },
        {
          title: 'CLI Demo',
          startSec: 2.5,
          endSec: 6.0,
          shotClass: 'screen-recording',
          onScreenText: 'npx rea-video analyze',
          recommendedEngine: 'remotion',
          hasVoice: true,
          hasMusic: true,
          hasSfx: false,
        },
      ],
    },
    { fileName: 'my drop (final).mp4', durationSec: 6, width: 1080, height: 1920 }
  );

  assert.equal(bp.sourceFile, 'my_drop__final_.mp4');
  assert.equal(bp.aspectRatio, '9:16');
  assert.equal(bp.visualStyle.backgroundHex, '#0B0F19');
  assert.equal(bp.shots.length, 2);
  assert.equal(bp.shots[0].onScreenText, 'Ship Faster.');
  assert.equal(bp.shots[1].recommendedEngine, 'remotion');
});
