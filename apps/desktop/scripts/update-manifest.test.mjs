import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createManifest } from './update-manifest.mjs';

test('universal macOS update serves both native architectures with its signature', () => {
  const result = createManifest({
    version: '0.1.1',
    baseUrl: 'https://example.com/releases/v0.1.1/',
    signature: 'signed',
    notes: 'Fixes',
  });
  assert.equal(result.version, '0.1.1');
  assert.deepEqual(Object.keys(result.platforms), ['darwin-aarch64', 'darwin-x86_64']);
  assert.equal(result.platforms['darwin-aarch64'].url, 'https://example.com/releases/v0.1.1/DontsKb.app.tar.gz');
  assert.equal(result.platforms['darwin-x86_64'].signature, 'signed');
});
test('rejects unsafe or incomplete publication metadata', () => {
  for (const patch of [
    { version: 'latest' },
    { baseUrl: 'http://example.com/' },
    { baseUrl: 'https://user:secret@example.com/' },
    { signature: '' },
  ]) {
    assert.throws(() =>
      createManifest({ version: '0.1.1', baseUrl: 'https://example.com/', signature: 'signed', ...patch }),
    );
  }
});

test('rejects publication of an older or identical latest version', async () => {
  const { assertNewerVersion } = await import('./update-manifest.mjs');
  assert.throws(() => assertNewerVersion('0.1.9', '0.2.0'));
  assert.throws(() => assertNewerVersion('0.2.0', '0.2.0'));
  assert.doesNotThrow(() => assertNewerVersion('0.10.0', '0.9.0'));
});
