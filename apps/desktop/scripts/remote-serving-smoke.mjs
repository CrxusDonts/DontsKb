import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
export async function verifyRemoteServing(baseURL) {
  for (const path of ['/', '/documents/probe']) {
    const response = await fetch(new URL(path, baseURL));
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') ?? '', /text\/html/);
    assert.equal(response.headers.get('cache-control'), 'no-cache');
    assert.match(response.headers.get('content-security-policy') ?? '', /script-src 'self'/);
    const html = await response.text();
    const src = html.match(/<script[^>]*src="([^"]+)"/)?.[1];
    assert.ok(src, 'Entrypoint must load a bundled script');
    const asset = await fetch(new URL(src, baseURL));
    assert.equal(asset.status, 200);
    assert.match(asset.headers.get('content-type') ?? '', /javascript/);
    assert.equal(asset.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  }
  const missing = await fetch(new URL('/assets/missing.js', baseURL));
  assert.equal(missing.status, 404);
  assert.doesNotMatch(await missing.text(), /<!doctype html>/i);
  const host = await fetch(new URL('/html-runtime-host.html', baseURL));
  assert.equal(host.status, 200);
  assert.equal(host.headers.get('cache-control'), 'no-cache');
  assert.equal(host.headers.get('content-security-policy'), null, 'HTML host keeps its own isolated meta CSP');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await verifyRemoteServing(process.argv[2]);
  console.log('Remote serving smoke passed: entry, assets, 404, CSP and HTML host.');
}
