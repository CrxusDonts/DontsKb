import assert from 'node:assert/strict';
import test from 'node:test';
import { mobilePreviewConfig } from '../scripts/preview-config.mjs';

const csp = "default-src 'self'; frame-src 'self' blob: https://embed.diagrams.net; connect-src 'self' https:";
test('adds exactly the configured public web origin while preserving the remaining CSP', () => {
  const patch = mobilePreviewConfig(
    csp,
    { DONTSKB_MOBILE_API_ORIGIN: 'https://api.example', DONTSKB_MOBILE_WEB_ORIGIN: 'https://notes.example' },
    false,
  );
  assert.equal(
    patch.app.security.csp,
    "default-src 'self'; frame-src 'self' blob: https://embed.diagrams.net https://notes.example; connect-src 'self' https:",
  );
  assert.ok(!patch.app.security.csp.includes('https:*'));
});
test('defaults the public reader to the compiled API origin and accepts explicit debug loopback only', () => {
  assert.ok(
    mobilePreviewConfig(csp, { DONTSKB_MOBILE_API_ORIGIN: 'https://api.example' }, false).app.security.csp.includes(
      'https://api.example',
    ),
  );
  assert.ok(
    mobilePreviewConfig(csp, { DONTSKB_MOBILE_WEB_ORIGIN: 'http://127.0.0.1:5173' }, true).app.security.csp.includes(
      'http://127.0.0.1:5173',
    ),
  );
  assert.throws(() => mobilePreviewConfig(csp, { DONTSKB_MOBILE_WEB_ORIGIN: 'http://127.0.0.1:5173' }, false));
});
test('rejects credentials, URL paths, wildcard hosts, remote cleartext and non-web schemes before creating build configuration', () => {
  for (const origin of [
    'http://notes.example',
    'https://name:secret@notes.example',
    'https://notes.example/blog',
    'https://*.example',
    'https://notes.example?token=bad',
    'tauri://localhost',
  ])
    assert.throws(() => mobilePreviewConfig(csp, { DONTSKB_MOBILE_WEB_ORIGIN: origin }, true), origin);
});
