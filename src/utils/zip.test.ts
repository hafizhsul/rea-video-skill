import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32, createZipArchive } from './zip';

test('crc32 matches standard IEEE 802.3 test vector', () => {
  const bytes = new TextEncoder().encode('123456789');
  assert.equal(crc32(bytes), 0xcbf43926);
});

test('createZipArchive writes valid PKZIP local, central, and EOCD signatures', () => {
  const archive = createZipArchive([
    { path: 'SKILL.md', content: '# Test Skill\n' },
    { path: 'scripts/run-pipeline.sh', content: '#!/usr/bin/env bash\necho ok\n' },
  ]);

  const view = new DataView(archive.buffer);
  // Local file header starts with PK\x03\x04
  assert.equal(view.getUint32(0, true), 0x04034b50);
  // EOCD record at the tail starts with PK\x05\x06
  const eocdPos = archive.length - 22;
  assert.equal(view.getUint32(eocdPos, true), 0x06054b50);
  assert.equal(view.getUint16(eocdPos + 8, true), 2);
  assert.equal(view.getUint16(eocdPos + 10, true), 2);
});
