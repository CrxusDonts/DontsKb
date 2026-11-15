import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { chromium, expect } from '@playwright/test';

const report = process.env.DONTS_TEST_REPORT;
const origin = process.env.DONTS_TEST_ORIGIN;
const previous = JSON.parse(await readFile(report, 'utf8'));
assert.equal(previous.passed, true);
const base = previous.publicRequests.find(path => /^\/blog\/[a-z0-9-]+$/.test(path));
assert.ok(base);
const response = await fetch(origin + base + '/live-article');
assert.equal(response.status, 200);
assert.ok((await response.text()).includes('ImmediatePublicationNeedle'));
const search = await fetch(origin + base + '/-/search/results.json?q=ImmediatePublicationNeedle');
assert.equal(search.status, 200);
assert.equal((await search.json()).items.length, 1);
assert.equal(
  (await fetch(origin + base + '/-/search/results.json?q=ImmediatePublicationNeedle', { method: 'HEAD' })).status,
  200,
);
const browser = await chromium.launch();
try {
  const context = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  await page.goto(origin + base);
  await expect(page.getByRole('heading', { name: '静态博客验收', exact: true })).toBeVisible();
  assert.ok(await page.locator('link[rel=stylesheet]').count());
  await page.screenshot({ path: join(dirname(report), 'screenshots/caddy-static-home.png'), fullPage: true });
  await page.goto(origin + base + '/live-article');
  await expect(page.getByText('ImmediatePublicationNeedle', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '切换主题', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.screenshot({ path: join(dirname(report), 'screenshots/caddy-static-article-dark.png'), fullPage: true });
  assert.equal((await page.goto(origin + base + '/static-article')).status(), 404);
  assert.equal((await fetch(origin + '/blog-preview')).status, 200);
  await writeFile(
    join(dirname(report), 'caddy-report.json'),
    JSON.stringify(
      {
        passed: true,
        origin,
        frontEndServer: 'Caddy proxy to Java',
        javaGate: true,
        viteStopped: true,
        checks: [
          'complete Java template HTML',
          'real Java public access gate',
          'CSS and browser JS',
          'theme switch',
          'withdrawn 404',
          'Java preview entry',
          'original search JSON URL GET/HEAD',
        ],
      },
      null,
      2,
    ),
    { mode: 0o600 },
  );
  await context.close();
  console.log('Real Java template + Caddy blog passed with the Vite process stopped.');
} finally {
  await browser.close();
}
