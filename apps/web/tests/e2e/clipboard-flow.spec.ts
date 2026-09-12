import { selectDocumentWithKeyboard } from './support/select-document';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { writeFile } from 'node:fs/promises';
import { build } from 'vite';
import { expect, test } from '@playwright/test';
import type { Editor } from '@tiptap/react';
import type { EditorBlock, EditorDocument } from '@dontskb/editor';
import {
  supportedMarkdown,
  unsupportedMarkdown,
  richHtml,
  paragraphRoundtripCases,
  codeSpanRoundtripCases,
} from '../../../../packages/editor/tests/fixtures/markdown/samples';
import { expectCaretAtParagraphEnd } from './support/editor-selection';
import { signInThroughUi } from './support/auth';
import { createCredentialSafeApiClient, type CredentialSafeApiClient } from './support/credential-safe-api-client';
import { expectNativeClipboard, prepareNativeClipboard, writeNativeClipboard } from './support/clipboard';
import { enterEditMode } from './support/edit-mode';

const clipboardPngBytes = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

async function uploadClipboardAsset(
  api: CredentialSafeApiClient,
  file: { name: string; mimeType: string; buffer: Buffer },
) {
  const response = await api.post('/api/v1/assets', { multipart: { file } });
  expect(response.status()).toBe(201);
  return response.json<{ id: string; filename: string; mimeType: string; size: number }>();
}

// Bundle the public codec into an isolated test page, independent of dev-server routes.
test('runs the standalone codec in the browser without executable Markdown HTML', async ({ page }) => {
  const built = await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
      minify: false,
      lib: {
        entry: fileURLToPath(new URL('../../../../packages/editor/src/markdown/markdown-codec.ts', import.meta.url)),
        name: 'TestMarkdownCodec',
        formats: ['iife'],
      },
    },
  });
  const output = Array.isArray(built) ? built[0]! : built;
  if (!('output' in output)) throw new Error('Expected a standalone codec bundle.');
  const script = output.output.find(chunk => chunk.type === 'chunk');
  if (!script || script.type !== 'chunk') throw new Error('Missing standalone codec bundle.');
  await page.route('**/__test-markdown-codec', route =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' }),
  );
  await page.goto('/__test-markdown-codec');
  await page.addScriptTag({ content: script.code });
  const result = await page.evaluate(
    async ({ supported, unsupported, paragraphCases, codeCases }) => {
      const { fromMarkdown, toMarkdown } = (
        window as unknown as { TestMarkdownCodec: typeof import('@dontskb/editor') }
      ).TestMarkdownCodec;
      const first = fromMarkdown(supported);
      const roundtrip = fromMarkdown(
        toMarkdown(first.content, { assetHref: () => './assets/x.png', documentHref: () => './note.md' }).markdown,
      );
      const degraded = fromMarkdown(unsupported);
      const literalRoundtrips = [
        ...paragraphCases.map(value => ({ value, code: false })),
        ...codeCases.map(value => ({ value, code: true })),
      ].map(({ value, code }) => {
        const source = {
          type: 'doc' as const,
          content: [
            {
              type: 'paragraph',
              attrs: { blockId: crypto.randomUUID() },
              content: [{ type: 'text', text: value, ...(code ? { marks: [{ type: 'code' }] } : {}) }],
            },
          ],
        };
        const exported = toMarkdown(source, { assetHref: () => './asset', documentHref: () => './doc' });
        const imported = fromMarkdown(exported.markdown);
        return { value, code, content: imported.content, warnings: exported.warnings };
      });
      const conflictingCode = ['[`label`](https://example.test)', '**`label`**', '*`label`*', '~~`label`~~'].map(
        source => fromMarkdown(`# Heading\n\n${source}\n\n- **ordinary**`),
      );
      return { first, roundtrip, degraded, literalRoundtrips, conflictingCode };
    },
    {
      supported: supportedMarkdown,
      unsupported: unsupportedMarkdown,
      paragraphCases: paragraphRoundtripCases,
      codeCases: codeSpanRoundtripCases,
    },
  );
  expect(result.first.contentSchemaVersion).toBe(2);
  expect(result.first.content.content?.map((node: EditorBlock) => node.type)).toEqual([
    'heading',
    'paragraph',
    'orderedList',
    'bulletList',
    'taskList',
    'blockquote',
    'horizontalRule',
    'codeBlock',
    'paragraph',
  ]);
  expect(result.roundtrip.content.content?.map((node: EditorBlock) => node.type)).toEqual(
    result.first.content.content?.map((node: EditorBlock) => node.type),
  );
  expect(result.degraded.warnings.map((warning: { code: string }) => warning.code)).toEqual(
    expect.arrayContaining(['UNSUPPORTED_BLOCK', 'EXTERNAL_IMAGE', 'LOSSY_FORMAT']),
  );
  expect(JSON.stringify(result.degraded.content)).toContain('<script>alert(1)</script>');
  for (const imported of result.conflictingCode) {
    expect(imported.content.content?.map((node: EditorBlock) => node.type)).toEqual([
      'heading',
      'paragraph',
      'bulletList',
    ]);
    expect(imported.content.content?.[1]?.content).toEqual([
      { type: 'text', text: 'label', marks: [{ type: 'code' }] },
    ]);
    expect(imported.content.content?.[2]?.content?.[0]?.content?.[0]?.content).toEqual([
      { type: 'text', text: 'ordinary', marks: [{ type: 'bold' }] },
    ]);
    expect(imported.warnings.map((warning: { code: string }) => warning.code)).toEqual(['LOSSY_FORMAT']);
  }
  for (const item of result.literalRoundtrips) {
    expect(item.content.content?.map((node: EditorBlock) => node.type)).toEqual(['paragraph']);
    const inline = item.content.content?.[0]?.content ?? [];
    expect(inline.map((node: EditorBlock) => node.text ?? '').join('')).toBe(item.value);
    if (item.code)
      expect(inline.every((node: EditorBlock) => node.marks?.some(mark => mark.type === 'code'))).toBe(true);
    expect(item.warnings).toEqual([]);
  }
});

test('pastes native HTML, Markdown, selected URL and literal code, undoing and saving stable version 2 blocks', async ({
  page,
}, testInfo) => {
  const { accessToken } = await signInThroughUi(page, testInfo);
  const api = createCredentialSafeApiClient(new URL(page.url()).origin, accessToken);
  await page.getByRole('button', { name: '新建页面', exact: true }).click();
  await expect(page).toHaveURL(/\/documents\/[0-9a-f-]{36}$/);
  const documentId = new URL(page.url()).pathname.split('/').at(-1)!;
  await page.getByRole('textbox', { name: '页面标题' }).fill(`Clipboard ${randomUUID()}`);
  await expect(page.getByLabel('保存状态')).toHaveText(/已保存/);
  const ids = { paragraph: randomUUID(), code: randomUUID(), tail: randomUUID() };
  const current = await (await api.get(`/api/v1/documents/${documentId}`)).json<{ revision: number }>();
  expect(
    (
      await api.patch(`/api/v1/documents/${documentId}`, {
        data: {
          baseRevision: current.revision,
          contentSchemaVersion: 2,
          content: {
            type: 'doc',
            content: [
              { type: 'paragraph', attrs: { blockId: ids.paragraph }, content: [{ type: 'text', text: '链接文字' }] },
              {
                type: 'codeBlock',
                attrs: { blockId: ids.code, language: 'java' },
                content: [{ type: 'text', text: 'old code' }],
              },
              { type: 'paragraph', attrs: { blockId: ids.tail }, content: [{ type: 'text', text: '末尾' }] },
            ],
          },
        },
      })
    ).ok(),
  ).toBe(true);
  await page.reload();
  const editor = page.getByRole('textbox', { name: '正文编辑器' });
  const paragraph = editor.locator(`[data-blockid="${ids.paragraph}"]`);
  await expect(paragraph).toHaveText('链接文字');
  await enterEditMode(page);
  await writeNativeClipboard(page, 'https://example.test/selected');
  await paragraph.click({ clickCount: 3 });
  await expect
    .poll(() =>
      editor.evaluate(el => {
        const e = (el as HTMLElement & { editor: Editor }).editor;
        return e.state.doc.textBetween(e.state.selection.from, e.state.selection.to);
      }),
    )
    .toBe('链接文字');
  await page.keyboard.press('ControlOrMeta+v');
  await expect(paragraph.getByRole('link')).toHaveText('链接文字');
  await expect(paragraph.getByRole('link')).toHaveAttribute('href', 'https://example.test/selected');

  const code = editor.getByRole('group', { name: '代码块' }).locator('pre > code');
  await writeNativeClipboard(page, '# literal\n- item', '<p><strong>wrong</strong></p>');
  await code.click({ clickCount: 3 });
  await expect
    .poll(() =>
      editor.evaluate(el => {
        const e = (el as HTMLElement & { editor: Editor }).editor;
        return e.state.doc.textBetween(e.state.selection.from, e.state.selection.to);
      }),
    )
    .toBe('old code');
  await page.keyboard.press('ControlOrMeta+v');
  await expect(code).toHaveText('# literal\n- item');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(code).toHaveText('old code');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(code).toHaveText('# literal\n- item');

  const tail = editor.locator(`[data-blockid="${ids.tail}"]`);
  await writeNativeClipboard(
    page,
    '\n\n# Imported heading\n\n- [x] done\n- [ ] todo\n\n> Quote\n\n---\n\n```java\nclass Note {}\n```',
  );
  await tail.click();
  await expect
    .poll(() =>
      editor.evaluate(el => (el as HTMLElement & { editor: Editor }).editor.state.selection.$from.parent.textContent),
    )
    .toBe('末尾');
  await page.keyboard.press('End');
  await page.keyboard.press('ControlOrMeta+v');
  await expect(editor.locator('h1')).toHaveText('Imported heading');
  await expect(editor.locator('ul[data-type="taskList"] li')).toHaveCount(2);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(editor.locator('h1')).toHaveCount(0);
  await expect(tail).toHaveText('末尾');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(editor.locator('h1')).toHaveText('Imported heading');

  let remoteRequests = 0;
  await page.route('https://clipboard-resource.invalid/**', route => {
    remoteRequests += 1;
    return route.abort();
  });
  await writeNativeClipboard(page, '网页 重点 链接\n第一项\n第二项\nunsafe远程图', richHtml);
  await tail.click();
  await expect
    .poll(() =>
      editor.evaluate(el => (el as HTMLElement & { editor: Editor }).editor.state.selection.$from.parent.textContent),
    )
    .toBe('末尾');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ControlOrMeta+v');
  await expect(editor.locator('strong').filter({ hasText: '重点' })).toHaveCount(1);
  await expect(editor).toContainText('远程图');
  expect(await editor.innerHTML()).not.toMatch(/<script|onclick=|onerror=|javascript:|<img/);
  expect(remoteRequests).toBe(0);
  await expect(page.getByLabel('保存状态')).toHaveText(/已保存/);
  const saved = await (await api.get(`/api/v1/documents/${documentId}`)).json<{
    content: EditorDocument;
    contentSchemaVersion: number;
  }>();
  expect(saved.contentSchemaVersion).toBe(2);
  const blocks = (node: EditorBlock): EditorBlock[] => [node, ...(node.content ?? []).flatMap(blocks)];
  const savedIds = blocks(saved.content).flatMap(node => (node.attrs?.blockId ? [node.attrs.blockId] : []));
  expect(savedIds).toEqual(expect.arrayContaining(Object.values(ids)));
  expect(new Set(savedIds).size).toBe(savedIds.length);
  await page.reload();
  await expect(paragraph.getByRole('link')).toHaveText('链接文字');
  await expect(editor.locator('h1')).toHaveText('Imported heading');
  await expect(editor).toContainText('远程图');
  await page.screenshot({ path: testInfo.outputPath('clipboard-saved.png') });
  expect(remoteRequests).toBe(0);
  const canonicalPath = testInfo.outputPath('canonical-content.json');
  await writeFile(canonicalPath, JSON.stringify(saved, null, 2));
  await testInfo.attach('canonical-content.json', { path: canonicalPath, contentType: 'application/json' });
});

test('native internal copy preserves callout and checked tasks with fresh pasted block identities', async ({
  page,
}, testInfo) => {
  const { accessToken } = await signInThroughUi(page, testInfo);
  const api = createCredentialSafeApiClient(new URL(page.url()).origin, accessToken);
  await page.getByRole('button', { name: '新建页面', exact: true }).click();
  await expect(page).toHaveURL(/\/documents\/[0-9a-f-]{36}$/);
  const documentId = new URL(page.url()).pathname.split('/').at(-1)!;
  await page.getByRole('textbox', { name: '页面标题' }).fill(`Internal clipboard ${randomUUID()}`);
  await expect(page.getByLabel('保存状态')).toHaveText(/已保存/);
  const ids = Array.from({ length: 8 }, () => randomUUID());
  const current = await (await api.get(`/api/v1/documents/${documentId}`)).json<{ revision: number }>();
  const content: EditorDocument = {
    type: 'doc',
    content: [
      {
        type: 'callout',
        attrs: { blockId: ids[0], kind: 'warning' },
        content: [{ type: 'paragraph', attrs: { blockId: ids[1] }, content: [{ type: 'text', text: 'Own warning' }] }],
      },
      {
        type: 'taskList',
        attrs: { blockId: ids[2] },
        content: [
          {
            type: 'taskItem',
            attrs: { blockId: ids[3], checked: true },
            content: [
              { type: 'paragraph', attrs: { blockId: ids[4] }, content: [{ type: 'text', text: 'Done task' }] },
            ],
          },
          {
            type: 'taskItem',
            attrs: { blockId: ids[5], checked: false },
            content: [
              { type: 'paragraph', attrs: { blockId: ids[6] }, content: [{ type: 'text', text: 'Todo task' }] },
            ],
          },
        ],
      },
      { type: 'paragraph', attrs: { blockId: ids[7] }, content: [{ type: 'text', text: 'Paste here' }] },
    ],
  };
  expect(
    (
      await api.patch(`/api/v1/documents/${documentId}`, {
        data: { baseRevision: current.revision, contentSchemaVersion: 2, content },
      })
    ).ok(),
  ).toBe(true);
  await page.reload();
  const editor = page.getByRole('textbox', { name: '正文编辑器' });
  const tail = editor.locator(`[data-blockid="${ids[7]}"]`);
  await expect(tail).toHaveText('Paste here');
  await prepareNativeClipboard(page);
  await enterEditMode(page);
  await tail.click();
  await selectDocumentWithKeyboard(page, editor);
  await expect
    .poll(() =>
      editor.evaluate(el => {
        const e = (el as HTMLElement & { editor: Editor }).editor;
        return e.state.selection.from === 0 && e.state.selection.to === e.state.doc.content.size;
      }),
    )
    .toBe(true);
  await page.keyboard.press('ControlOrMeta+c');
  // Select and collapse natively, then wait for both DOM and PM to observe it.
  await tail.click({ clickCount: 3 });
  await expect
    .poll(() =>
      editor.evaluate(el => {
        const e = (el as HTMLElement & { editor: Editor }).editor;
        return e.state.doc.textBetween(e.state.selection.from, e.state.selection.to);
      }),
    )
    .toBe('Paste here');
  await page.keyboard.press('ArrowRight');
  await expectCaretAtParagraphEnd(editor, ids[7]!, 'Paste here');
  await page.keyboard.press('End');
  await expectCaretAtParagraphEnd(editor, ids[7]!, 'Paste here');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ControlOrMeta+v');
  const pasteHere = editor.locator('p').filter({ hasText: /^Paste here$/ });
  await expect(pasteHere).toHaveCount(2);
  for (const text of ['Own warning', 'Done task', 'Todo task'])
    await expect(editor.locator('p').filter({ hasText: new RegExp(`^${text}$`) })).toHaveCount(2);
  const callouts = editor.getByRole('group', { name: '提示块' });
  await expect(callouts).toHaveCount(2);
  await expect(callouts.nth(1)).toHaveAttribute('data-callout-kind', 'warning');
  await expect(editor.locator('ul[data-type="taskList"] > li')).toHaveCount(4);
  expect(
    await editor
      .locator('ul[data-type="taskList"] > li')
      .evaluateAll(items => items.map(item => item.getAttribute('data-checked'))),
  ).toEqual(['true', 'false', 'true', 'false']);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(callouts).toHaveCount(1);
  await expect(pasteHere).toHaveCount(1);
  for (const text of ['Own warning', 'Done task', 'Todo task'])
    await expect(editor.locator('p').filter({ hasText: new RegExp(`^${text}$`) })).toHaveCount(1);
  await expect(editor.locator('ul[data-type="taskList"] > li')).toHaveCount(2);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(callouts).toHaveCount(2);
  await expect(page.getByLabel('保存状态')).toHaveText(/已保存/);
  const saved = await (await api.get(`/api/v1/documents/${documentId}`)).json<{
    content: EditorDocument;
    contentSchemaVersion: number;
  }>();
  const collectIds = (node: EditorBlock): unknown[] =>
    [node.attrs?.blockId, ...(node.content ?? []).flatMap(collectIds)].filter(Boolean);
  const savedIds = collectIds(saved.content);
  const collectText = (node: EditorBlock): string[] =>
    [node.text ?? '', ...(node.content ?? []).flatMap(collectText)].filter(Boolean);
  expect(collectText(saved.content)).toEqual([
    'Own warning',
    'Done task',
    'Todo task',
    'Paste here',
    'Own warning',
    'Done task',
    'Todo task',
    'Paste here',
  ]);
  expect(
    saved.content.content?.filter(
      node => node.type === 'paragraph' && node.content?.map(child => child.text ?? '').join('') === 'Paste here',
    ),
  ).toHaveLength(2);
  expect(saved.contentSchemaVersion).toBe(2);
  for (const id of ids) expect(savedIds.filter(savedId => savedId === id)).toHaveLength(1);
  expect(new Set(savedIds).size).toBe(savedIds.length);
  expect(saved.content.content?.filter(node => node.type === 'callout')).toHaveLength(2);
  expect(
    saved.content.content
      ?.filter(node => node.type === 'taskList')
      .map(node => node.content?.map(item => item.attrs?.checked)),
  ).toEqual([
    [true, false],
    [true, false],
  ]);
  await page.reload();
  await expect(callouts).toHaveCount(2);
  await expect(editor.locator('ul[data-type="taskList"] > li')).toHaveCount(4);
  await expect(pasteHere).toHaveCount(2);
  await page.screenshot({ path: testInfo.outputPath('internal-clipboard-saved.png') });
  await writeFile(testInfo.outputPath('internal-canonical-content.json'), JSON.stringify(saved, null, 2));
});

test('native rich cut crosses pages with assets and internal links, fresh block identities and undo restoration', async ({
  page,
}, testInfo) => {
  const { accessToken } = await signInThroughUi(page, testInfo);
  const api = createCredentialSafeApiClient(new URL(page.url()).origin, accessToken);
  const [image, attachment] = await Promise.all([
    uploadClipboardAsset(api, { name: 'clipboard-pixel.png', mimeType: 'image/png', buffer: clipboardPngBytes }),
    uploadClipboardAsset(api, {
      name: 'clipboard-notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('portable clipboard attachment\n'),
    }),
  ]);
  const linkedResponse = await api.post('/api/v1/documents', {
    data: {
      title: `Clipboard linked target ${randomUUID()}`,
      content: {
        type: 'doc',
        content: [
          { type: 'paragraph', attrs: { blockId: randomUUID() }, content: [{ type: 'text', text: 'Linked target' }] },
        ],
      },
    },
  });
  expect(linkedResponse.status()).toBe(201);
  const linked = await linkedResponse.json<{ id: string }>();
  const sourceIds = Array.from({ length: 4 }, () => randomUUID());
  const sourceContent: EditorDocument = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: sourceIds[0] },
        content: [
          { type: 'text', text: 'Open ' },
          {
            type: 'internalLink',
            attrs: { targetDocumentId: linked.id, targetBlockId: 'linked-block', label: 'linked page' },
          },
        ],
      },
      {
        type: 'assetImage',
        attrs: {
          blockId: sourceIds[1],
          assetId: image.id,
          filename: image.filename,
          mimeType: image.mimeType,
          size: image.size,
          alt: 'Clipboard pixel',
        },
      },
      {
        type: 'attachment',
        attrs: {
          blockId: sourceIds[2],
          assetId: attachment.id,
          filename: attachment.filename,
          mimeType: attachment.mimeType,
          size: attachment.size,
          alt: null,
        },
      },
      { type: 'paragraph', attrs: { blockId: sourceIds[3] }, content: [{ type: 'text', text: 'Source tail' }] },
    ],
  };
  const sourceResponse = await api.post('/api/v1/documents', {
    data: {
      title: `Clipboard source ${randomUUID()}`,
      content: sourceContent,
    },
  });
  expect(sourceResponse.status()).toBe(201);
  const source = await sourceResponse.json<{ id: string; workspaceId: string }>();
  const destinationResponse = await api.post('/api/v1/documents', {
    data: {
      title: `Clipboard destination ${randomUUID()}`,
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            attrs: { blockId: randomUUID() },
            content: [{ type: 'text', text: 'Replace destination' }],
          },
        ],
      },
    },
  });
  expect(destinationResponse.status()).toBe(201);
  const destination = await destinationResponse.json<{ id: string }>();

  await page.goto(`/documents/${source.id}`);
  const editor = page.getByRole('textbox', { name: '正文编辑器' });
  expect(
    await editor.evaluate(element => {
      const currentEditor = (element as HTMLElement & { editor: Editor }).editor;
      return currentEditor.extensionManager.extensions.find(extension => extension.name === 'structuredClipboard')
        ?.options.workspaceId;
    }),
  ).toBe(source.workspaceId);
  await expect(editor.getByRole('img', { name: 'Clipboard pixel', exact: true })).toBeVisible();
  await expect(editor.getByRole('group', { name: '附件 clipboard-notes.txt', exact: true })).toBeVisible();
  await prepareNativeClipboard(page);
  await enterEditMode(page);
  await editor.click();
  await selectDocumentWithKeyboard(page, editor);
  await page.keyboard.press('ControlOrMeta+x');
  await expect(editor.getByRole('img', { name: 'Clipboard pixel', exact: true })).toHaveCount(0);
  await expect(editor.getByRole('group', { name: '附件 clipboard-notes.txt', exact: true })).toHaveCount(0);
  await expectNativeClipboard(
    page,
    `Open linked page (${new URL(`/documents/${linked.id}?block=linked-block`, page.url()).href})\n\nClipboard pixel\n\nclipboard-notes.txt\n\nSource tail`,
  );
  await editor.focus();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(editor.getByRole('img', { name: 'Clipboard pixel', exact: true })).toBeVisible();
  await expect(page.getByLabel('保存状态')).toHaveText(/已保存/);
  const restoredSource = await (await api.get(`/api/v1/documents/${source.id}`)).json<{ content: EditorDocument }>();
  expect(restoredSource.content).toEqual(sourceContent);

  await page.goto(`/documents/${destination.id}`);
  await expect(editor).toContainText('Replace destination');
  await enterEditMode(page);
  await editor.click();
  await selectDocumentWithKeyboard(page, editor);
  await page.keyboard.press('ControlOrMeta+v');
  await expect(editor.getByRole('img', { name: 'Clipboard pixel', exact: true })).toBeVisible();
  await expect(editor.getByRole('group', { name: '附件 clipboard-notes.txt', exact: true })).toBeVisible();
  const internalLink = editor
    .locator('[data-internal-link][data-target-document-id]')
    .filter({ hasText: 'linked page' });
  await expect(internalLink).toHaveAttribute('data-target-document-id', linked.id);
  await expect(internalLink).toHaveAttribute('data-target-block-id', 'linked-block');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(editor).toContainText('Replace destination');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(editor.getByRole('img', { name: 'Clipboard pixel', exact: true })).toBeVisible();
  await expect(page.getByLabel('保存状态')).toHaveText(/已保存/);

  const saved = await (await api.get(`/api/v1/documents/${destination.id}`)).json<{ content: EditorDocument }>();
  const pastedImage = saved.content.content?.find(node => node.type === 'assetImage');
  const pastedAttachment = saved.content.content?.find(node => node.type === 'attachment');
  const pastedLink = saved.content.content
    ?.flatMap(node => node.content ?? [])
    .find(node => node.type === 'internalLink');
  expect(pastedImage?.attrs?.assetId).toBe(image.id);
  expect(pastedAttachment?.attrs?.assetId).toBe(attachment.id);
  expect(pastedLink?.attrs).toEqual({
    targetDocumentId: linked.id,
    targetBlockId: 'linked-block',
    label: 'linked page',
  });
  const collectIds = (node: EditorBlock): string[] => [
    ...(typeof node.attrs?.blockId === 'string' ? [node.attrs.blockId] : []),
    ...(node.content ?? []).flatMap(collectIds),
  ];
  const pastedIds = collectIds(saved.content);
  for (const sourceId of sourceIds) expect(pastedIds).not.toContain(sourceId);
  expect(new Set(pastedIds).size).toBe(pastedIds.length);
  await page.reload();
  await expect(editor.getByRole('img', { name: 'Clipboard pixel', exact: true })).toBeVisible();
  await expect(editor.getByRole('group', { name: '附件 clipboard-notes.txt', exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('cross-page-rich-clipboard.png'), fullPage: true });
});
