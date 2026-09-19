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
