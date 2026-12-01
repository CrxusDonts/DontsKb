import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';

const png = readFileSync(new URL('../../../public/apple-touch-icon.png', import.meta.url));

export async function exerciseBlogCover(page: Page, dialog: Locator) {
  type Metadata = { id: string; fileName: string; contentType: string; size: number; sha256: string };
  const requests: { operationId: string; fileName: string }[] = [];
  const assets = new Map<string, Metadata>();
  let rejectPaste = true;
  await page.route('**/api/v1/assets/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let data;
    if (path.endsWith('/uploads')) {
      const body = route.request().postDataJSON();
      requests.push(body);
      if (body.fileName === 'pasted.png' && rejectPaste) {
        rejectPaste = false;
        await route.fulfill({ status: 503, json: { code: 'unavailable', desc: '模拟票据响应丢失', data: null } });
        return;
      }
      const id = 'cover-' + body.fileName;
      const metadata = { ...body, id, createdAt: '2026-12-02T00:00:00Z' };
      assets.set(id, metadata);
      data = {
        status: 'pending',
        asset: metadata,
        method: 'PUT',
        url: new URL('/fixture-cover-object', route.request().url()).href,
        headers: {},
      };
    } else if (path.endsWith('/content')) {
      await route.fulfill({ contentType: 'application/octet-stream', body: png });
      return;
    } else {
      const id = path.endsWith('/complete') ? path.split('/').at(-2)! : path.split('/').at(-1)!;
      data = assets.get(id);
      if (!data) throw new Error('Unexpected asset ' + path);
    }
    await route.fulfill({ json: { code: 'success', desc: '', data } });
  });
  await page.route('**/fixture-cover-object', async route => {
    expect(route.request().method()).toBe('PUT');
    expect(route.request().headers().authorization).toBeUndefined();
    await route.fulfill({ status: 200, body: '' });
  });
  const field = dialog.getByRole('region', { name: '文章封面' });
  const pond = field.locator('file-pond');
  await expect(pond).toBeVisible();
  const picker = page.waitForEvent('filechooser');
  await pond.getByRole('button', { name: '选择文件' }).click();
  await (await picker).setFiles({ name: 'chosen.png', mimeType: 'image/png', buffer: png });
  await expect(field.getByRole('img', { name: '当前封面' })).toBeVisible();
  const dispatchFiles = async (target: Locator, gesture: 'paste' | 'drop', names: string[]) => {
    await target.evaluate(
      (element, { gesture, names, encoded }) => {
        const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
        const data = new DataTransfer();
        for (const name of names) data.items.add(new File([bytes], name, { type: 'image/png' }));
        if (gesture === 'paste') {
          const event = new Event('paste', { bubbles: true, cancelable: true, composed: true });
          Object.defineProperty(event, 'clipboardData', { value: data });
          element.dispatchEvent(event);
        } else {
          for (const type of ['dragenter', 'dragover', 'drop'])
            element.dispatchEvent(
              new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true, composed: true }),
            );
        }
      },
      { gesture, names, encoded: png.toString('base64') },
    );
  };
  await field.focus();
  const zone = pond.locator('file-pond-frame');
  await dispatchFiles(zone, 'drop', ['a.png', 'b.png']);
  await expect(field.getByRole('alert')).toContainText('一张');
  await dispatchFiles(zone, 'drop', ['dropped.png']);
  await expect.poll(() => requests.map(r => r.fileName)).toEqual(['chosen.png', 'dropped.png']);
  await expect(field.getByText('正在上传封面…')).toHaveCount(0);
  await dispatchFiles(dialog.getByRole('heading', { name: '发布范围', exact: true }), 'paste', ['outside.png']);
  await field.focus();
  await dispatchFiles(field, 'paste', ['pasted.png']);
  await expect(field.getByRole('button', { name: '重试上传' })).toBeVisible();
  await expect(field.getByRole('img', { name: '当前封面' })).toBeVisible();
  await field.getByRole('button', { name: '重试上传' }).click();
  await expect(field.getByText('正在上传封面…')).toHaveCount(0);
  await expect(field.getByRole('img', { name: '当前封面' })).toBeVisible();
  expect(requests.map(r => r.fileName)).toEqual(['chosen.png', 'dropped.png', 'pasted.png', 'pasted.png']);
  expect(requests[2]!.operationId).toBe(requests[3]!.operationId);
  const evidence = process.env.DONTSKB_COVER_SCREENSHOT;
  if (evidence && page.viewportSize()?.width === 1280 && test.info().project.name === 'chromium') {
    await dialog.locator('[data-publish-scroll]').evaluate(element => {
      element.scrollTop = 0;
    });
    await dialog.screenshot({ path: evidence, animations: 'disabled' });
  }
  await field.getByRole('button', { name: '移除封面' }).click();
  await expect(field.getByRole('img', { name: '当前封面' })).toHaveCount(0);
  await dispatchFiles(field, 'paste', ['final.png']);
  await expect(field.getByRole('img', { name: '当前封面' })).toBeVisible();
  return 'cover-final.png';
}
