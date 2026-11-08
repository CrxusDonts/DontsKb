import { createHash } from 'node:crypto';
import type { BackendComponents } from '@dontskb/api-client';
import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires a Vite source fixture.');
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);
const assetId = '11111111-1111-4111-8111-111111111111';
for (const readonly of [false, true]) {
  test(`private image bytes retry a failed read and clear on logout (readonly=${readonly})`, async ({
    page,
    context,
  }) => {
    const origin = new URL(process.env.E2E_BASE_URL ?? 'http://localhost:5173').origin;
    await context.addCookies([{ name: 'fixture-cookie', value: 'synthetic', url: origin }]);
    let metadataReads = 0;
    let contentReads = 0;
    const contentCookies: boolean[] = [];
    await page.route(`**/api/v1/assets/${assetId}`, route => {
      metadataReads++;
      return route.fulfill({
        json: {
          code: 'success',
          desc: '成功',
          data: {
            id: assetId,
            fileName: 'pixel.png',
            contentType: 'image/png',
            size: png.length,
            sha256: createHash('sha256').update(png).digest('hex'),
            createdAt: '2026-11-08T00:00:00Z',
          } satisfies BackendComponents['schemas']['Asset'],
        },
      });
    });
    await page.route(`**/api/v1/assets/${assetId}/content`, route => {
      contentReads++;
      contentCookies.push(Boolean(route.request().headers().cookie));
      return route.fulfill({
        contentType: 'application/octet-stream',
        status: contentReads === 1 ? 503 : 200,
        body: contentReads === 1 ? Buffer.from('unavailable') : png,
      });
    });
    await page.goto(`/tests/e2e/fixtures/signed-images.html${readonly ? '?readonly' : ''}`);
    const image = page.getByRole('img', { name: '私有图片', exact: true });
    await expect(page.getByRole('alert')).toContainText('无法加载图片');
    await page.getByRole('button', { name: '重试', exact: true }).click();
    await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(1);
    expect(metadataReads).toBe(2);
    expect(contentReads).toBe(2);
    expect(await image.getAttribute('src')).toMatch(/^blob:/);
    expect(contentCookies).toEqual([false, false]);
    await page.reload();
    await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(1);
    expect(metadataReads).toBe(3);
    expect(contentReads).toBe(3);
    await page.getByRole('button', { name: readonly ? '放大查看：私有图片' : '查看原图', exact: true }).click();
    const viewer = page.getByRole('dialog', { name: '私有图片', exact: true });
    await expect(viewer.getByRole('img', { name: '私有图片' })).toBeVisible();
    expect(contentReads).toBe(3);
    await page
      .getByRole('button', { name: '退出图片预览', includeHidden: true })
      .evaluate(button => (button as HTMLButtonElement).click());
    await expect(viewer).toHaveCount(0);
    await expect(image).toHaveCount(0);
  });
}
