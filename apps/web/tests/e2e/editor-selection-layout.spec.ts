import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import type { EditorBlock, EditorDocument } from '@dontskb/editor';
import { CURRENT_CONTENT_SCHEMA_VERSION } from '@dontskb/editor';
import { expect, test } from '@playwright/test';
import type { Editor } from '@tiptap/react';
import { signInThroughUi } from './support/auth';
import { writeNativeClipboard } from './support/clipboard';
import { createCredentialSafeApiClient } from './support/credential-safe-api-client';
import { enterEditMode } from './support/edit-mode';
import { expectCaretAtParagraphEnd } from './support/editor-selection';
import { selectDocumentWithKeyboard } from './support/select-document';

const paragraph = (text: string): EditorBlock => ({
  type: 'paragraph',
  attrs: { blockId: randomUUID(), textAlign: null },
  content: [{ type: 'text', text }],
});
const callout = (): EditorBlock => ({
  type: 'callout',
  attrs: { blockId: randomUUID(), kind: 'note' },
  content: [paragraph('Callout content')],
});

for (const kind of ['callout', 'codeBlock'] as const) {
  for (const action of ['click', 'ArrowRight'] as const) {
    test(`${kind} toolbar lets all selection collapse by ${action}, then input paste undo and save`, async ({
      page,
    }, testInfo) => {
      const { accessToken } = await signInThroughUi(page, testInfo);
      const api = createCredentialSafeApiClient(new URL(page.url()).origin, accessToken);
      await page
        .getByRole('navigation', { name: '页面列表' })
        .getByRole('button', { name: '新建文章', exact: true })
        .click();
      await expect(page).toHaveURL(/\/documents\/[0-9a-f-]{36}$/);
      const id = new URL(page.url()).pathname.split('/').at(-1)!;
      await page.getByRole('textbox', { name: '页面标题' }).fill(`Selection ${randomUUID()}`);
      await expect(page.getByLabel('保存状态')).toHaveText(/已保存/);
      const tail = paragraph('Destination');
      const block =
        kind === 'callout'
          ? callout()
          : {
              type: 'codeBlock',
              attrs: { blockId: randomUUID(), language: 'java' },
              content: [{ type: 'text', text: 'class Note {}' }],
            };
      const content: EditorDocument = { type: 'doc', content: [block, tail] };
      const current = await (await api.get(`/api/v1/documents/${id}`)).json<{ revision: number }>();
      expect(
        (
          await api.patch(`/api/v1/documents/${id}`, {
            data: { baseRevision: current.revision, contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION, content },
          })
        ).ok(),
      ).toBe(true);
      await page.reload();
      const editor = page.getByRole('textbox', { name: '正文编辑器' });
      const destination = editor.locator(`[data-blockid="${tail.attrs!.blockId}"]`);
      await expect(destination).toHaveText('Destination');
      // Refreshing an existing page lands in browse mode; editing needs the explicit switch.
      await enterEditMode(page);
      await writeNativeClipboard(page, ' pasted');
      await destination.click();
      await selectDocumentWithKeyboard(page, editor);
      await expect
        .poll(() =>
          editor.evaluate(el => (el as HTMLElement & { editor: Editor }).editor.state.selection.toJSON().type),
        )
        .toBe('all');
      if (action === 'click')
        await destination.click(); // normal center/blank-space click, never a precision text click
      else await page.keyboard.press('ArrowRight');
      await expectCaretAtParagraphEnd(editor, String(tail.attrs!.blockId), 'Destination');
      await page.keyboard.type(' typed');
      await expect(destination).toHaveText('Destination typed');
      await page.keyboard.press('ControlOrMeta+z');
      await expect(destination).toHaveText('Destination');
      await expectCaretAtParagraphEnd(editor, String(tail.attrs!.blockId), 'Destination');
      await page.keyboard.press('ControlOrMeta+v');
      await expect(destination).toHaveText('Destination pasted');
      await page.keyboard.press('ControlOrMeta+z');
      await expect(destination).toHaveText('Destination');
      await page.keyboard.press('ControlOrMeta+Shift+z');
      await expect(destination).toHaveText('Destination pasted');
      await expect(page.getByLabel('保存状态')).toHaveText(/已保存/);
      const saved = await (await api.get(`/api/v1/documents/${id}`)).json<{ content: EditorDocument }>();
      expect(saved.content.content?.[0]).toEqual(block);
      expect(saved.content.content?.[1]?.attrs?.blockId).toBe(tail.attrs!.blockId);
      expect(saved.content.content?.[1]?.content).toEqual([{ type: 'text', text: 'Destination pasted' }]);
      await page.reload();
      await expect(destination).toHaveText('Destination pasted');
      await page.screenshot({ path: testInfo.outputPath('selection-saved.png') });
    });
  }
}

test('task item aligns its first line and preserves nested ordinary list and callout layout', async ({
  page,
}, testInfo) => {
  const { accessToken } = await signInThroughUi(page, testInfo);
  const api = createCredentialSafeApiClient(new URL(page.url()).origin, accessToken);
  await page
    .getByRole('navigation', { name: '页面列表' })
    .getByRole('button', { name: '新建文章', exact: true })
    .click();
  await expect(page).toHaveURL(/\/documents\/[0-9a-f-]{36}$/);
  const id = new URL(page.url()).pathname.split('/').at(-1)!;
  await page.getByRole('textbox', { name: '页面标题' }).fill(`Task layout ${randomUUID()}`);
  await expect(page.getByLabel('保存状态')).toHaveText(/已保存/);
  const current = await (await api.get(`/api/v1/documents/${id}`)).json<{ revision: number }>();
  const content: EditorDocument = {
    type: 'doc',
    content: [
      {
        type: 'taskList',
        attrs: { blockId: randomUUID() },
        content: [
          {
            type: 'taskItem',
            attrs: { blockId: randomUUID(), checked: true },
            content: [
              paragraph('Task first line'),
              {
                type: 'bulletList',
                attrs: { blockId: randomUUID() },
                content: [
                  { type: 'listItem', attrs: { blockId: randomUUID() }, content: [paragraph('Nested ordinary list')] },
                ],
              },
              callout(),
              paragraph('Task last line'),
            ],
          },
        ],
      },
      paragraph('End'),
    ],
  };
  expect(
    (
      await api.patch(`/api/v1/documents/${id}`, {
        data: { baseRevision: current.revision, contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION, content },
      })
    ).ok(),
  ).toBe(true);
  await page.reload();
  const editor = page.getByRole('textbox', { name: '正文编辑器' });
  const item = editor.locator('ul[data-type="taskList"] > li');
  await expect(item).toContainText('Task first line');
  const layout = await item.evaluate(el => {
    const label = el.querySelector(':scope > label')!;
    const first = el.querySelector(':scope > div > p:first-child')!;
    const last = el.querySelector(':scope > div > p:last-child')!;
    const ordinary = el.querySelector('ul:not([data-type="taskList"]) > li')!;
    const nestedControl = el.querySelector('.callout-toolbar label');
    return {
      labelTop: label.getBoundingClientRect().top,
      firstTop: first.getBoundingClientRect().top,
      firstMargin: getComputedStyle(first).marginTop,
      lastMargin: getComputedStyle(last).marginBottom,
      ordinaryDisplay: getComputedStyle(ordinary).display,
      nestedControlDisplay: nestedControl ? getComputedStyle(nestedControl).display : null,
    };
  });
  await writeFile(testInfo.outputPath('task-layout.json'), JSON.stringify(layout, null, 2));
  await page.screenshot({ path: testInfo.outputPath('task-layout.png') });
  expect(Math.abs(layout.labelTop - layout.firstTop)).toBeLessThanOrEqual(1);
  expect(layout.firstMargin).toBe('0px');
  expect(layout.lastMargin).toBe('0px');
  expect(layout.ordinaryDisplay).toBe('list-item');
  expect(layout.nestedControlDisplay).not.toBe('inline-grid');
  await expect(item.getByRole('checkbox')).toBeChecked();
  await expect(item.getByRole('group', { name: '提示块' })).toContainText('Callout content');
});
