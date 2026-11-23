import { expect, type Page, test } from '@playwright/test';

const entry = new URL('../../flutter_client/assets/editor/index.html', import.meta.url).href;
const attrs = {
  blockId: 'html-block',
  assetId: 'f3aa46ab-4034-46d7-a342-47cd22db5350',
  filename: 'example.html',
  mimeType: 'text/html',
  size: 52,
  title: '内嵌的页面',
  caption: '测试说明',
  height: 420,
  blockHeight: null,
  externalResources: false,
};

async function open(page: Page) {
  const events: Record<string, unknown>[] = [];
  await page.exposeFunction('recordHtmlEvent', (raw: string) => events.push(JSON.parse(raw)));
  await page.addInitScript(() => {
    Object.defineProperty(window, 'webkit', {
      configurable: true,
      value: {
        messageHandlers: {
          editor: {
            postMessage: (raw: string) =>
              (window as unknown as { recordHtmlEvent: (raw: string) => void }).recordHtmlEvent(raw),
          },
        },
      },
    });
  });
  await page.goto(entry);
  await page.evaluate(() =>
    window.dontskbReceive({
      type: 'open',
      session: 'html-session',
      content: { type: 'doc', content: [{ type: 'paragraph', attrs: { blockId: 'anchor' } }] },
    }),
  );
  return events;
}

test('HTML insertion removes the slash command only on commit and edits the same block', async ({ page }) => {
  const events = await open(page);
  const editor = page.locator('.tiptap');
  await editor.click();
  await page.keyboard.type('/html');
  await page.getByRole('option', { name: /HTML/ }).click();
  const opens = () => events.filter(event => event.type === 'htmlOpen');
  await expect.poll(opens).toHaveLength(1);
  await expect(editor).toContainText('/html');
  await page.evaluate(
    ({ requestId, attributes }) =>
      window.dontskbReceive({
        type: 'htmlApply',
        session: 'html-session',
        requestId,
        attributes,
      }),
    { requestId: opens()[0].requestId as number, attributes: attrs },
  );
  const block = editor.locator('[data-blockid="html-block"]');
  await expect(block).toContainText('内嵌的页面');
  await expect(editor).not.toContainText('/html');
  await block.getByRole('button', { name: '编辑 HTML' }).click();
  await expect.poll(opens).toHaveLength(2);
  expect(opens()[1]).toMatchObject({ mode: 'edit', initial: attrs });
  await page.evaluate(
    ({ requestId, attributes }) =>
      window.dontskbReceive({
        type: 'htmlApply',
        session: 'html-session',
        requestId,
        attributes,
      }),
    { requestId: opens()[1].requestId as number, attributes: { ...attrs, title: '标题已更新' } },
  );
  await expect(block).toContainText('标题已更新');
  await expect(editor.locator('.html-card')).toHaveCount(1);
  await block.getByRole('button', { name: '查看 HTML 源码' }).click();
  await expect
    .poll(() => events.filter(event => event.type === 'viewHtmlSource'))
    .toEqual([expect.objectContaining({ assetId: attrs.assetId })]);
});

test('full-width slash insertion is committed once when the host retries', async ({ page }) => {
  const events = await open(page);
  const editor = page.locator('.tiptap');
  await editor.click();
  await page.keyboard.type('／html');
  await page.getByRole('option', { name: /HTML/ }).click();
  const opens = () => events.filter(event => event.type === 'htmlOpen');
  await expect.poll(opens).toHaveLength(1);
  await page.evaluate(
    ({ requestId, attributes }) => {
      const message = { type: 'htmlApply', session: 'html-session', requestId, attributes };
      window.dontskbReceive(message);
      window.dontskbReceive(message);
    },
    { requestId: opens()[0].requestId as number, attributes: attrs },
  );
  await expect(editor.locator('.html-card')).toHaveCount(1);
  await expect.poll(() => events.filter(event => event.type === 'htmlApplied' && event.ok === true)).toHaveLength(2);
  await expect(editor).not.toContainText('／html');
});

test('a dropped HTML file preloads a private authoring session and a cancelled session rejects its late result', async ({
  page,
}) => {
  const events = await open(page);
  const editor = page.locator('.tiptap');
  await editor.click();
  await editor.evaluate(root => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['<!doctype html><title>Dropped</title>'], 'drag.htm', { type: 'text/html' }));
    const box = root.getBoundingClientRect();
    root.dispatchEvent(
      new DragEvent('drop', {
        bubbles: true,
        cancelable: true,
        dataTransfer: transfer,
        clientX: box.left + 4,
        clientY: box.top + 10,
      }),
    );
  });
  const opens = () => events.filter(event => event.type === 'htmlOpen');
  await expect
    .poll(opens)
    .toEqual([expect.objectContaining({ mode: 'insert', filename: 'drag.htm', bytes: expect.any(String) })]);
  await page.evaluate(
    ({ requestId, attributes }) => {
      window.dontskbReceive({ type: 'htmlCancel', session: 'html-session', requestId });
      window.dontskbReceive({ type: 'htmlApply', session: 'html-session', requestId, attributes });
    },
    { requestId: opens()[0].requestId as number, attributes: attrs },
  );
  await expect
    .poll(() => events.filter(event => event.type === 'htmlApplied'))
    .toEqual([expect.objectContaining({ ok: false, reason: 'stale' })]);
  await expect(editor.locator('.html-card')).toHaveCount(0);
});
