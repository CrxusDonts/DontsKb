import { expect, test, type Page } from '@playwright/test';

const entry =
  process.env.DONTSKB_EDITOR_FIXTURE ?? new URL('../../flutter_client/assets/editor/index.html', import.meta.url).href;
const blockId = '7c41b335-ff82-488b-b3cc-58aae63ba225';
const source = '10c9e055-cc98-40f5-9873-efdd12c68ce1';
const preview = 'a32589b3-1d3b-49e5-bd91-81df6c310da4';
const source2 = '2147a546-5426-49a4-b3e8-394cc52e71f2';
const preview2 = '33347866-5575-44f8-9d33-92eb2305f2ed';

async function open(page: Page, readOnly = false) {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'webkit', {
      configurable: true,
      value: {
        messageHandlers: {
          editor: {
            postMessage: (value: string) => {
              document.dispatchEvent(new CustomEvent('test-editor-message', { detail: value }));
            },
          },
        },
      },
    });
  });
  await page.goto(entry);
  await page.evaluate(
    ({ blockId, readOnly }) => {
      document.addEventListener('test-editor-message', event => {
        const root = document.documentElement;
        const messages = JSON.parse(root.dataset.messages || '[]');
        messages.push(JSON.parse((event as CustomEvent<string>).detail));
        root.dataset.messages = JSON.stringify(messages);
      });
      window.dontskbReceive({
        type: 'open',
        session: 'test',
        readOnly,
        content: {
          type: 'doc',
          content: [
            {
              type: 'diagram',
              attrs: {
                blockId,
                title: '架构',
                sourceAssetId: null,
                previewAssetId: null,
                widthPercent: 80,
                alignment: 'center',
                blockHeight: 300,
              },
            },
            { type: 'paragraph', attrs: { blockId: 'p1' } },
          ],
        },
      });
    },
    { blockId, readOnly },
  );
}
async function messages(page: Page) {
  return page.evaluate(() => JSON.parse(document.documentElement.dataset.messages || '[]'));
}
async function last(page: Page, type: string) {
  await expect
    .poll(async () => (await messages(page)).filter((item: { type: string }) => item.type === type).length)
    .toBeGreaterThan(0);
  return (await messages(page)).filter((item: { type: string }) => item.type === type).at(-1);
}
async function snapshot(page: Page) {
  await page.evaluate(() => window.dontskbReceive({ type: 'snapshot', session: 'test', requestId: 987 }));
  return (await last(page, 'snapshot')).content.content[0].attrs;
}
async function respond(page: Page, requestId: number, ids = [source, preview]) {
  await page.evaluate(
    ({ requestId, blockId, ids }) =>
      window.dontskbReceive({
        type: 'diagramUpdate',
        session: 'test',
        requestId,
        blockId,
        sourceAssetId: ids[0],
        previewAssetId: ids[1],
      }),
    { requestId, blockId, ids },
  );
}

test('replacement preserves presentation and undo; stale old references are rejected', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: '创建图表' }).click();
  const first = await last(page, 'editDiagram');
  expect(first).toMatchObject({ blockId, sourceAssetId: null, previewAssetId: null });
  await respond(page, first.requestId);
  expect(await last(page, 'diagramUpdated')).toMatchObject({ requestId: first.requestId, ok: true });
  expect(await snapshot(page)).toMatchObject({
    blockId,
    title: '架构',
    sourceAssetId: source,
    previewAssetId: preview,
    widthPercent: 80,
    alignment: 'center',
    blockHeight: 300,
  });
  await page.getByRole('button', { name: '在内嵌画板中编辑' }).click();
  const second = await last(page, 'editDiagram');
  expect(second).toMatchObject({ sourceAssetId: source, previewAssetId: preview });
  await page.locator('.ProseMirror p').click();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await snapshot(page)).sourceAssetId).toBeNull();
  await respond(page, second.requestId, [source2, preview2]);
  expect(await last(page, 'diagramUpdated')).toMatchObject({ requestId: second.requestId, ok: false, reason: 'stale' });
  expect(await snapshot(page)).toMatchObject({ blockId, sourceAssetId: null, previewAssetId: null });
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect.poll(async () => (await snapshot(page)).sourceAssetId).toBe(source);
});

test('read-only hides editing, and cancellation blocks late results', async ({ page }) => {
  await open(page, true);
  await expect(page.getByRole('button', { name: '创建图表' })).toBeHidden();
  await page.locator('.native-diagram-canvas').dblclick();
  expect((await messages(page)).filter((item: { type: string }) => item.type === 'editDiagram')).toHaveLength(0);
  await open(page);
  await page.getByRole('button', { name: '创建图表' }).click();
  const request = await last(page, 'editDiagram');
  await page.evaluate(
    requestId => window.dontskbReceive({ type: 'diagramCancel', session: 'test', requestId }),
    request.requestId,
  );
  await respond(page, request.requestId);
  expect(await last(page, 'diagramUpdated')).toMatchObject({ requestId: request.requestId, ok: false });
  expect(await snapshot(page)).toMatchObject({ sourceAssetId: null, previewAssetId: null });
});

test('slash menu inserts an empty diagram', async ({ page }) => {
  await open(page);
  await page.locator('.ProseMirror p').click();
  await page.keyboard.type('/drawio');
  await page.getByText('Draw.io 图表', { exact: true }).click();
  await expect(page.locator('.native-diagram')).toHaveCount(2);
});
