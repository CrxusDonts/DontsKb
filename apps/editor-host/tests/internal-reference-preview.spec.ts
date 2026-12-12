import { expect, test, type Page } from '@playwright/test';

const entry = new URL('../../flutter_client/assets/editor/index.html', import.meta.url).href;
const first = '4f9bdb07-007b-4986-b6bb-04f3c5f7e98c';
const second = 'c91446c4-82b3-4b46-94af-1c2679a4d5ee';

async function editorFixture(page: Page) {
  const events: Record<string, unknown>[] = [];
  await page.exposeFunction('previewEvent', (json: string) => events.push(JSON.parse(json)));
  await page.addInitScript(() => {
    Object.defineProperty(window, 'webkit', {
      value: {
        messageHandlers: {
          editor: {
            postMessage: (json: string) =>
              (window as unknown as { previewEvent: (raw: string) => void }).previewEvent(json),
          },
        },
      },
    });
  });
  await page.goto(entry);
  await page.evaluate(
    ({ first, second }) =>
      window.dontskbReceive({
        type: 'open',
        session: 'preview-test',
        referencePreviewEnabled: true,
        content: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              attrs: { blockId: 'first' },
              content: [
                {
                  type: 'internalLink',
                  attrs: { targetDocumentId: first, targetBlockId: 'block-one', label: '第一条引用' },
                },
              ],
            },
            {
              type: 'paragraph',
              attrs: { blockId: 'second' },
              content: [
                { type: 'internalLink', attrs: { targetDocumentId: second, targetBlockId: null, label: '第二条引用' } },
              ],
            },
          ],
        },
      }),
    { first, second },
  );
  return (type: string) => events.filter(event => event.type === type);
}

test('reference card rejects a late summary and preserves the linked block when previewing', async ({ page }) => {
  const events = await editorFixture(page);
  const card = page.getByRole('dialog', { name: '页面预览' });
  const firstLink = page.getByRole('link', { name: '第一条引用' });
  const secondLink = page.getByRole('link', { name: '第二条引用' });
  await firstLink.hover();
  await expect.poll(() => events('requestDocumentPreview')).toHaveLength(1);
  await secondLink.focus();
  await expect.poll(() => events('requestDocumentPreview')).toHaveLength(2);
  const [old, current] = events('requestDocumentPreview');
  expect(old.documentId).toBe(first);
  expect(current.documentId).toBe(second);
  await expect
    .poll(() => events('cancelDocumentPreview'))
    .toContainEqual(expect.objectContaining({ requestId: old.requestId }));
  await page.evaluate(
    ({ old, current }) => {
      window.dontskbReceive({
        type: 'documentPreview',
        session: 'preview-test',
        requestId: old,
        title: '旧页面',
        excerpt: '旧摘要',
      });
      window.dontskbReceive({
        type: 'documentPreview',
        session: 'preview-test',
        requestId: current,
        title: '目标页面',
        excerpt: '<b>仅作为文字</b>',
      });
    },
    { old: old.requestId as number, current: current.requestId as number },
  );
  await expect(card).toContainText('目标页面');
  await expect(card).toContainText('<b>仅作为文字</b>');
  await expect(card).not.toContainText('旧摘要');
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();
  await expect(secondLink).toBeFocused();

  await firstLink.click({ modifiers: ['Alt'] });
  await expect
    .poll(() => events('peekInternalLink'))
    .toEqual([expect.objectContaining({ documentId: first, blockId: 'block-one' })]);
  expect(events('openInternalLink')).toEqual([]);
});
