import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// Exercise the shipped policy in a real browser: native attachment downloads
// read an already-authorized in-memory Blob before passing its bytes to Rust.
for (const config of ['tauri.conf.json', 'tauri.local.conf.json']) {
  test(`desktop attachment bytes remain readable under ${config}`, async ({ page }) => {
    const { app } = JSON.parse(readFileSync(new URL(`../../../desktop/src-tauri/${config}`, import.meta.url), 'utf8'));
    await page.route('http://desktop-policy.local/', route =>
      route.fulfill({
        contentType: 'text/html',
        headers: { 'Content-Security-Policy': app.security.csp },
        body: '<!doctype html><title>Desktop policy fixture</title>',
      }),
    );
    await page.goto('http://desktop-policy.local/');
    const bytes = await page.evaluate(async () => {
      const url = URL.createObjectURL(new Blob(['native attachment bytes']));
      try {
        return await (await fetch(url)).text();
      } catch {
        return 'blocked by policy';
      } finally {
        URL.revokeObjectURL(url);
      }
    });
    expect(bytes).toBe('native attachment bytes');
  });
}

test('remote workspace CSP keeps Blob workers and isolated HTML host while refusing external scripts', async ({
  page,
}) => {
  const caddy = readFileSync(new URL('../../Caddyfile', import.meta.url), 'utf8');
  const policy = caddy.match(/header Content-Security-Policy "([^"]+)"/)?.[1];
  expect(policy).toBeTruthy();
  await page.route('http://desktop-policy.local/', route =>
    route.fulfill({
      contentType: 'text/html',
      headers: { 'Content-Security-Policy': policy! },
      body: '<!doctype html><title>Remote workspace</title>',
    }),
  );
  await page.route('http://desktop-policy.local/html-runtime-host.html', route =>
    route.fulfill({
      contentType: 'text/html',
      body: readFileSync(new URL('../../public/html-runtime-host.html', import.meta.url), 'utf8'),
    }),
  );
  await page.goto('http://desktop-policy.local/');
  const workerResult = await page.evaluate(async () => {
    const url = URL.createObjectURL(new Blob(['postMessage("worker-ready")'], { type: 'text/javascript' }));
    const worker = new Worker(url);
    try {
      return await new Promise(resolve => {
        worker.onmessage = event => resolve(event.data);
        worker.onerror = () => resolve('blocked');
      });
    } finally {
      worker.terminate();
      URL.revokeObjectURL(url);
    }
  });
  expect(workerResult).toBe('worker-ready');
  const blocked = await page.evaluate(
    async () =>
      await new Promise<boolean>(resolve => {
        const script = document.createElement('script');
        script.src = 'https://script.fixture.test/not-allowed.js';
        script.onerror = () => resolve(true);
        script.onload = () => resolve(false);
        document.body.append(script);
      }),
  );
  expect(blocked).toBe(true);
  const hostReady = await page.evaluate(
    async () =>
      await new Promise<boolean>(resolve => {
        const frame = document.createElement('iframe');
        frame.sandbox.add('allow-scripts');
        frame.src = '/html-runtime-host.html#csp-fixture';
        window.addEventListener('message', event => {
          if (event.source === frame.contentWindow && event.data?.type === 'dontskb-html-host-ready') resolve(true);
        });
        document.body.append(frame);
      }),
  );
  expect(hostReady).toBe(true);
});
