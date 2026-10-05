import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { Editor } from '@tiptap/react';
import type { EditorDocument, EditorBlock } from '@dontskb/editor';
import { CURRENT_CONTENT_SCHEMA_VERSION } from '@dontskb/editor';
import { signInThroughUi } from './support/auth';
import { createCredentialSafeApiClient } from './support/credential-safe-api-client';
import { enterEditMode } from './support/edit-mode';

async function clickText(page: Page, block: Locator, text: string) {
  await block.click({ position: { x: 25, y: 10 } });
  const editor = page.getByRole('textbox', { name: '正文编辑器' });
  // A native pointer-up and its selectionchange arrive separately. Wait for
  // Tiptap to consume that event; never set selection or expose a test global.
  await expect
    .poll(() =>
      editor.evaluate(el => (el as HTMLElement & { editor: Editor }).editor.state.selection.$from.parent.textContent),
    )
    .toBe(text);
}

async function hoverHandle(page: Page, block: Locator) {
  const box = await block.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + 30, box!.y + Math.min(box!.height / 2, 16));
  const grip = page.getByRole('button', { name: '块操作', exact: true });
  await expect(grip).toBeVisible();
  return grip;
}

async function dragBlock(
  page: Page,
  from: Locator,
  to: Locator,
  side: 'before' | 'after' = 'before',
  screenshot?: string,
) {
  const grip = await hoverHandle(page, from);
  const source = await grip.boundingBox();
  const target = await to.boundingBox();
  expect(source).not.toBeNull();
  expect(target).not.toBeNull();
  await page.mouse.move(source!.x + source!.width / 2, source!.y + source!.height / 2);
  await page.mouse.down();
  await page.mouse.move(source!.x + source!.width / 2 + 12, source!.y + source!.height / 2, { steps: 4 });
  const x = target!.x + 10;
  const y = side === 'before' ? target!.y + 3 : target!.y + target!.height - 3;
  await page.mouse.move(x, y, { steps: 16 });
  await page.mouse.move(x + 1, y, { steps: 2 });
  await expect(page.getByRole('status', { name: '块放置位置' })).toBeVisible();
  if (screenshot) {
    await expect(page.getByRole('status', { name: '块放置位置' })).toHaveText('无序列表内');
    await page.screenshot({ path: screenshot });
  }
  await page.mouse.up();
}

test('moves nested items and contiguous blocks through pointer and keyboard, with stable saved identities', async ({
  browserName,
  page,
}, testInfo) => {
  const { accessToken } = await signInThroughUi(page, testInfo);
  if (browserName === 'chromium')
    await page
      .context()
      .grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin });
  const api = createCredentialSafeApiClient(new URL(page.url()).origin, accessToken);
  await page.getByRole('button', { name: '新建文章', exact: true }).click();
  await expect(page).toHaveURL(/\/documents\/[0-9a-f-]{36}$/);
  const documentId = new URL(page.url()).pathname.split('/').at(-1)!;
  await page.getByRole('textbox', { name: '页面标题' }).fill(`Block interactions ${randomUUID().slice(0, 8)}`);
  await expect(page.getByLabel('保存状态')).toHaveText(/已保存/);
  const id = Object.fromEntries(
    [
      'a',
      'b',
      'c',
      'left',
      'right',
      'one',
      'two',
      'three',
      'four',
      'oneP',
      'twoP',
      'threeP',
      'fourP',
      'callout',
      'calloutP',
      'end',
    ].map(key => [key, randomUUID()]),
  );
  const p = (key: string, text: string) => ({
    type: 'paragraph',
    attrs: { blockId: id[key]! },
    content: [{ type: 'text', text }],
  });
  const item = (key: string, text: string) => ({
    type: 'listItem',
    attrs: { blockId: id[key]! },
    content: [p(`${key}P`, text)],
  });
  const content: EditorDocument = {
    type: 'doc',
    content: [
      p('a', 'Alpha block'),
      p('b', 'Beta block'),
      p('c', 'Gamma block'),
      {
        type: 'bulletList',
        attrs: { blockId: id.left! },
        content: [item('one', 'First item'), item('two', 'Second item'), item('three', 'Third item')],
      },
      { type: 'bulletList', attrs: { blockId: id.right! }, content: [item('four', 'Fourth item')] },
      { type: 'callout', attrs: { blockId: id.callout!, kind: 'note' }, content: [p('calloutP', 'Callout retained')] },
      p('end', 'Last block'),
    ],
  };
  const current = await (await api.get(`/api/v1/documents/${documentId}`)).json<{ revision: number }>();
  expect(
    (
      await api.patch(`/api/v1/documents/${documentId}`, {
        data: { baseRevision: current.revision, contentSchemaVersion: 2, content },
      })
    ).ok(),
  ).toBe(true);
  await page.reload();
  const editor = page.getByRole('textbox', { name: '正文编辑器' });
  const block = (key: string) => editor.locator(`[data-blockid="${id[key]}"]`);
  await expect(block('a')).toBeVisible();
  // Refreshing an existing page lands in browse mode; editing needs the explicit switch.
  await enterEditMode(page);

  await clickText(page, block('b'), 'Beta block');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Shift+ArrowDown');
  await expect(editor.locator('.ProseMirror-selectednoderange')).toHaveCount(2);
  await page.screenshot({ path: testInfo.outputPath('range-selection.png') });
  await page.keyboard.press('ControlOrMeta+Shift+ArrowUp');
  await expect(editor.locator(':scope > p').first()).toHaveText('Beta block');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(editor.locator(':scope > p').first()).toHaveText('Alpha block');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(editor.locator(':scope > p').first()).toHaveText('Beta block');

  await dragBlock(page, block('b'), block('a'), 'after');
  await expect(editor.locator(':scope > p').first()).toHaveText('Alpha block');
  await expect(editor.locator('.ProseMirror-selectednoderange')).toHaveCount(2);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(editor.locator(':scope > p').first()).toHaveText('Beta block');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(editor.locator(':scope > p').first()).toHaveText('Alpha block');

  await dragBlock(page, block('two'), block('four'), 'before', testInfo.outputPath('nested-destination.png'));
  await expect(block('right').locator(':scope > li')).toHaveText(['Second item', 'Fourth item']);
  await expect(block('left').locator(':scope > li')).toHaveText(['First item', 'Third item']);
  await page.screenshot({ path: testInfo.outputPath('nested-drop.png') });
  await page.keyboard.press('ControlOrMeta+z');
  await expect(block('left').locator(':scope > li')).toHaveCount(3);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(block('right').locator(':scope > li')).toHaveText(['Second item', 'Fourth item']);

  await clickText(page, block('threeP'), 'Third item');
  await page.keyboard.press('Tab');
  await expect(block('one').locator('ul > li')).toHaveText(['Third item']);
  await page.keyboard.press('Shift+Tab');
  await expect(block('left').locator(':scope > li')).toHaveText(['First item', 'Third item']);

  const grip = await hoverHandle(page, block('b'));
  await grip.click();
  await expect(page.getByRole('menuitem', { name: '在上方插入块' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: '在下方插入块' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: '复制块链接' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: '块链接已复制' })).toBeVisible();
  // Read clipboard through a genuine browser paste, supported in both engines.
  await page.evaluate(() => {
    const input = document.createElement('textarea');
    input.setAttribute('aria-label', 'Clipboard verification');
    document.body.append(input);
  });
  const clipboard = page.getByRole('textbox', { name: 'Clipboard verification' });
  await clipboard.focus();
  await page.keyboard.press('ControlOrMeta+v');
  const link = `${new URL(page.url()).origin}/documents/${documentId}?block=${id.b}`;
  await expect(clipboard).toHaveValue(link);
  await clipboard.evaluate(element => element.remove());

  await expect(page.getByLabel('保存状态')).toHaveText(/已保存/);
  const saved = await (await api.get(`/api/v1/documents/${documentId}`)).json<{
    content: EditorDocument;
    contentSchemaVersion: number;
  }>();
  expect(saved.contentSchemaVersion).toBe(CURRENT_CONTENT_SCHEMA_VERSION);
  expect(saved.content.content?.map(node => node.attrs?.blockId)).toEqual([
    id.a,
    id.b,
    id.c,
    id.left,
    id.right,
    id.callout,
    id.end,
  ]);
  expect(saved.content.content?.[3]?.content?.map(node => node.attrs?.blockId)).toEqual([id.one, id.three]);
  expect(saved.content.content?.[4]?.content?.map(node => node.attrs?.blockId)).toEqual([id.two, id.four]);
  const flatten = (node: EditorBlock): string[] => [
    node.attrs?.blockId as string,
    ...(node.content ?? []).filter(n => n.type !== 'text').flatMap(flatten),
  ];
  expect(saved.content.content!.flatMap(flatten).sort()).toEqual(Object.values(id).sort());
  const canonicalPath = testInfo.outputPath('canonical-content.json');
  await writeFile(
    canonicalPath,
    JSON.stringify({ content: saved.content, contentSchemaVersion: saved.contentSchemaVersion }, null, 2),
  );
  await testInfo.attach('canonical-content.json', { path: canonicalPath, contentType: 'application/json' });
  await page.goto(link);
  await expect(block('b')).toHaveClass(/block-target/);
  await expect(block('right').locator(':scope > li')).toHaveText(['Second item', 'Fourth item']);
});
