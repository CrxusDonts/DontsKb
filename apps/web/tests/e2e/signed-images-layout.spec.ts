import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires a Vite source fixture.');
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

for (const readonly of [false, true]) {
  test(`native private images refresh a failed grant once and clear on logout (readonly=${readonly})`, async ({
    page,
    context,
  }) => {
    let fail = true;
    const requests: Array<{ authorized: boolean; cookie: boolean; referrer: boolean }> = [];
    const server = createServer((request, response) => {
      requests.push({
        authorized: Boolean(request.headers.authorization),
        cookie: Boolean(request.headers.cookie),
        referrer: Boolean(request.headers.referer),
      });
      response.writeHead(fail ? 403 : 200, {
        'Access-Control-Allow-Origin': '*',
        'Content-Type': 'image/png',
        'Cache-Control': 'no-store',
      });
      response.end(fail ? '' : png);
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      // A storage-origin cookie must not accompany anonymous native image reads.
      await context.addCookies([{ name: 'fixture-cookie', value: 'synthetic', url: origin }]);
      let grants = 0;
      await page.route('**/api/v1/assets/access', route => {
        grants++;
        if (grants === 2) fail = false;
        // Intentionally return the same URL: signing twice within a second can do this.
        return route.fulfill({
          json: {
            assets: [
              {
                id: '11111111-1111-4111-8111-111111111111',
                url: `${origin}/image?grant=synthetic`,
                expiresAt: new Date(Date.now() + 86400_000).toISOString(),
              },
            ],
          },
        });
      });
      await page.goto(`/tests/e2e/fixtures/signed-images.html${readonly ? '?readonly' : ''}`);
      const image = page.getByRole('img', { name: '私有图片', exact: true });
      await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(1);
      expect(grants).toBe(2);
      expect((await image.getAttribute('src'))?.startsWith(origin)).toBe(true);
      expect(requests).toHaveLength(2);
      expect(requests.every(request => !request.authorized && !request.cookie && !request.referrer)).toBe(true);
      await page.reload();
      await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(1);
      expect(grants).toBe(3);
      await page.getByRole('button', { name: readonly ? '放大查看：私有图片' : '查看原图', exact: true }).click();
      const viewer = page.getByRole('dialog', { name: '私有图片', exact: true });
      await expect(viewer.getByRole('img', { name: '私有图片' })).toBeVisible();
      expect(grants).toBe(3);
      expect(requests.every(request => !request.authorized && !request.cookie && !request.referrer)).toBe(true);
      // Simulate a remote sign-out while the modal makes background controls inert.
      await page
        .getByRole('button', { name: '退出图片预览', includeHidden: true })
        .evaluate(button => (button as HTMLButtonElement).click());
      await expect(viewer).toHaveCount(0);
      await expect(image).toHaveCount(0);
    } finally {
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  });
}
