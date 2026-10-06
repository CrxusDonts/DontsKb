import { writeFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test.use({ video: 'on' });
test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires the in-memory Vite fixture.');

for (const width of [1440, 375]) {
  test(`page deletion stays visible while busy and can be undone after navigation at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.addInitScript(() =>
      localStorage.setItem(
        'dontskb:auth:refresh:v1',
        JSON.stringify({ refreshToken: 'fixture-only', refreshExpiresAt: '2099-01-01T00:00:00Z' }),
      ),
    );
    let releaseTrash: (() => void) | undefined;
    let restoreAttempts = 0;
    await page.route('**/api/**', async route => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/v1/auth/refresh')
        return route.fulfill({
          json: {
            tokenType: 'Bearer',
            accessToken: 'fixture-only',
            expiresIn: 900,
            refreshToken: 'fixture-only',
            refreshExpiresAt: '2099-01-01T00:00:00Z',
          },
        });
      if (path.endsWith('/fixture-parent/trash')) {
        expect(route.request().postDataJSON()).toEqual({ baseRevision: 1 });
        await new Promise<void>(resolve => {
          releaseTrash = resolve;
        });
        return route.fulfill({ json: { revision: 2 } });
      }
      if (path.endsWith('/fixture-parent/restore')) {
        expect(route.request().postDataJSON()).toEqual({ baseRevision: 2 });
        restoreAttempts++;
        if (restoreAttempts === 1) return route.fulfill({ status: 503, json: { detail: '暂时无法恢复，请重试' } });
        return route.fulfill({ json: { revision: 3 } });
      }
      return route.fulfill({ json: [] });
    });
    await page.goto('/tests/e2e/fixtures/page-creation.html');
    await expect(page.getByRole('heading', { name: '原页面', exact: true })).toBeVisible();
    if (width < 720) await page.getByLabel('更多页面操作').click();
    await page.getByRole('button', { name: '页面操作', exact: true }).click();
    await page.getByRole('menuitem', { name: '移入回收站', exact: true }).click();
    const confirmation = page.getByRole('dialog', { name: '将页面移入回收站' });
    await confirmation.getByRole('button', { name: '确认移入回收站' }).click();
    await expect(confirmation.getByRole('button', { name: '正在移入…' })).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(confirmation).toBeVisible();
    await expect.poll(() => Boolean(releaseTrash)).toBe(true);
    releaseTrash!();
    await expect(confirmation).toBeHidden();
    const undo = page.getByRole('status').filter({ hasText: '已移入回收站' });
    await expect(undo).toBeVisible();
    await undo.getByRole('button', { name: '撤销', exact: true }).click();
    await expect(page.getByRole('button', { name: '重试撤销' })).toBeVisible();
    await page.getByRole('button', { name: '重试撤销' }).click();
    await expect(page.getByRole('heading', { name: '原页面', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '重试撤销' })).toHaveCount(0);
    expect(restoreAttempts).toBe(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test.describe(`long document with ${reducedMotion}`, () => {
    test('keeps 500+ blocks stable across mode changes and honors motion preference', async ({ page }, testInfo) => {
      await page.emulateMedia({ reducedMotion });
      await page.setViewportSize({ width: 375, height: 812 });
      await page.addInitScript(() => {
        const animate = Element.prototype.animate;
        const fades: number[] = [];
        Object.assign(window, { documentFadeDurations: fades });
        Element.prototype.animate = function (keyframes, options) {
          if (this.classList.contains('writing-canvas'))
            fades.push(typeof options === 'number' ? options : Number(options?.duration));
          return animate.call(this, keyframes, options);
        };
        localStorage.setItem('dontskb:reading-font', 'serif');
      });
      await page.goto('/tests/e2e/fixtures/page-creation.html?outline&long-document');
      const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
      await expect(editor).toHaveAttribute('contenteditable', 'false');
      expect(await editor.locator(':scope > [data-blockid]').count()).toBeGreaterThan(500);
      await expect(editor).toHaveCSS('font-family', /Songti SC/);
      const y = (await editor.boundingBox())!.y;
      await page.evaluate(() => {
        const samples: number[] = [];
        let previous = performance.now();
        let frame = 0;
        const sample = (now: number) => {
          samples.push(now - previous);
          previous = now;
          frame = requestAnimationFrame(sample);
        };
        frame = requestAnimationFrame(sample);
        Object.assign(window, {
          stopFrameSample: () => {
            cancelAnimationFrame(frame);
            return samples;
          },
        });
      });
      await page.getByLabel('更多页面操作').click();
      await page.getByRole('button', { name: '编辑页面', exact: true }).click();
      await expect(editor).toHaveAttribute('contenteditable', 'true');
      expect((await editor.boundingBox())!.y).toBe(y);
      await page.getByLabel('更多页面操作').click();
      await page.getByRole('button', { name: '完成编辑，返回浏览', exact: true }).click();
      await expect(editor).toHaveAttribute('contenteditable', 'false');
      expect((await editor.boundingBox())!.y).toBe(y);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const fades = await page.evaluate(
        () => (window as unknown as { documentFadeDurations: number[] }).documentFadeDurations,
      );
      if (reducedMotion === 'reduce') expect(fades).toHaveLength(0);
      else expect(fades).toContain(140);
      expect(
        await page.locator('.workspace-shell').evaluate(el => getComputedStyle(el).transitionProperty),
      ).not.toContain('grid-template-columns');
      const frameGaps = await page.evaluate(() =>
        (window as unknown as { stopFrameSample: () => number[] }).stopFrameSample(),
      );
      const ordered = [...frameGaps].sort((a, b) => a - b);
      const frameSamplePath = testInfo.outputPath('long-document-frame-samples.json');
      await writeFile(
        frameSamplePath,
        JSON.stringify(
          {
            engine: testInfo.project.name,
            reducedMotion,
            blockCount: await editor.locator(':scope > [data-blockid]').count(),
            sampleCount: ordered.length,
            medianMs: ordered[Math.floor(ordered.length * 0.5)],
            p95Ms: ordered[Math.floor(ordered.length * 0.95)],
            maxMs: ordered.at(-1),
            frameGaps,
          },
          null,
          2,
        ),
      );
      await testInfo.attach('long-document-frame-samples.json', {
        path: frameSamplePath,
        contentType: 'application/json',
      });
      // The restore feedback must mark the current reading region without navigating.
      await editor.locator('[data-blockid="section-20"]').scrollIntoViewIfNeeded();
      await page.evaluate(() => {
        Object.assign(window, { focusBeforeRestore: document.activeElement });
      });
      const beforeRestore = await page.evaluate(() => ({
        scrollTop: document.querySelector('.workspace-main')!.scrollTop,
        active: document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName,
      }));
      await page.evaluate(() =>
        window.dispatchEvent(new CustomEvent('dontskb:document-restored', { detail: { documentId: 'other-page' } })),
      );
      await expect(editor.locator('.document-restored-flash')).toHaveCount(0);
      await page.evaluate(() =>
        window.dispatchEvent(
          new CustomEvent('dontskb:document-restored', { detail: { documentId: 'fixture-parent' } }),
        ),
      );
      await expect(editor.locator('.document-restored-flash')).toHaveCount(1);
      await expect(editor.locator('.document-restored-flash')).toBeInViewport();
      expect(
        await page.evaluate(() => ({
          scrollTop: document.querySelector('.workspace-main')!.scrollTop,
          active: document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName,
        })),
      ).toEqual(beforeRestore);
      expect(
        await page.evaluate(
          () => document.activeElement === (window as unknown as { focusBeforeRestore: Element }).focusBeforeRestore,
        ),
      ).toBe(true);
      await expect(editor.locator('.document-restored-flash')).toHaveCount(0);
    });
  });
}
