import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { writeFile } from 'node:fs/promises';
import { build } from 'vite';
import { expect, test } from '@playwright/test';
import type { Editor } from '@tiptap/react';
import type { EditorBlock, EditorDocument } from '@dontskb/editor';
import { supportedMarkdown, unsupportedMarkdown, richHtml, paragraphRoundtripCases, codeSpanRoundtripCases } from '../../../../packages/editor/tests/fixtures/markdown/samples';
import { expectCaretAtParagraphEnd } from './support/editor-selection';
import { signInThroughUi } from './support/auth';
import { createCredentialSafeApiClient } from './support/credential-safe-api-client';
import { prepareNativeClipboard, writeNativeClipboard } from './support/clipboard';

// Bundle the public codec into an isolated test page, independent of dev-server routes.
test('runs the standalone codec in the browser without executable Markdown HTML', async ({ page }) => {
  const built = await build({ configFile: false, logLevel: 'silent', build: {
    write: false, minify: false,
    lib: { entry: fileURLToPath(new URL('../../../../packages/editor/src/markdown/markdown-codec.ts', import.meta.url)), name: 'TestMarkdownCodec', formats: ['iife'] },
  } });
  const output = Array.isArray(built) ? built[0]! : built;
  if (!('output' in output)) throw new Error('Expected a standalone codec bundle.');
  const script = output.output.find(chunk => chunk.type === 'chunk');
  if (!script || script.type !== 'chunk') throw new Error('Missing standalone codec bundle.');
  await page.route('**/__test-markdown-codec', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' }));
  await page.goto('/__test-markdown-codec');
  await page.addScriptTag({ content: script.code });
  const result = await page.evaluate(async ({ supported, unsupported, paragraphCases, codeCases }) => {
    const { fromMarkdown, toMarkdown } = (window as unknown as { TestMarkdownCodec: typeof import('@dontskb/editor') }).TestMarkdownCodec;
    const first = fromMarkdown(supported);
    const roundtrip = fromMarkdown(toMarkdown(first.content, { assetHref: () => './assets/x.png', documentHref: () => './note.md' }).markdown);
    const degraded = fromMarkdown(unsupported);
    const literalRoundtrips = [...paragraphCases.map(value => ({ value, code: false })), ...codeCases.map(value => ({ value, code: true }))].map(({ value, code }) => {
      const source = { type: 'doc' as const, content: [{ type: 'paragraph', attrs: { blockId: crypto.randomUUID() }, content: [{ type: 'text', text: value, ...(code ? { marks: [{ type: 'code' }] } : {}) }] }] };
      const exported = toMarkdown(source, { assetHref: () => './asset', documentHref: () => './doc' });
      const imported = fromMarkdown(exported.markdown);
      return { value, code, content: imported.content, warnings: exported.warnings };
    });
    const conflictingCode = ['[`label`](https://example.test)', '**`label`**', '*`label`*', '~~`label`~~'].map(source => fromMarkdown(`# Heading\n\n${source}\n\n- **ordinary**`));
    return { first, roundtrip, degraded, literalRoundtrips, conflictingCode };
  }, { supported: supportedMarkdown, unsupported: unsupportedMarkdown, paragraphCases: paragraphRoundtripCases, codeCases: codeSpanRoundtripCases });
  expect(result.first.contentSchemaVersion).toBe(2);
  expect(result.first.content.content?.map((node: EditorBlock) => node.type)).toEqual(['heading','paragraph','orderedList','bulletList','taskList','blockquote','horizontalRule','codeBlock','paragraph']);
  expect(result.roundtrip.content.content?.map((node: EditorBlock) => node.type)).toEqual(result.first.content.content?.map((node: EditorBlock) => node.type));
  expect(result.degraded.warnings.map((warning: {code: string}) => warning.code)).toEqual(expect.arrayContaining(['UNSUPPORTED_BLOCK','EXTERNAL_IMAGE','LOSSY_FORMAT']));
  expect(JSON.stringify(result.degraded.content)).toContain('<script>alert(1)</script>');
  for (const imported of result.conflictingCode) {
    expect(imported.content.content?.map((node: EditorBlock) => node.type)).toEqual(['heading', 'paragraph', 'bulletList']);
    expect(imported.content.content?.[1]?.content).toEqual([{ type: 'text', text: 'label', marks: [{ type: 'code' }] }]);
    expect(imported.content.content?.[2]?.content?.[0]?.content?.[0]?.content).toEqual([{ type: 'text', text: 'ordinary', marks: [{ type: 'bold' }] }]);
    expect(imported.warnings.map((warning: { code: string }) => warning.code)).toEqual(['LOSSY_FORMAT']);
  }
  for (const item of result.literalRoundtrips) {
    expect(item.content.content?.map((node: EditorBlock) => node.type)).toEqual(['paragraph']);
    const inline = item.content.content?.[0]?.content ?? [];
    expect(inline.map((node: EditorBlock) => node.text ?? '').join('')).toBe(item.value);
    if (item.code) expect(inline.every((node: EditorBlock) => node.marks?.some(mark => mark.type === 'code'))).toBe(true);
    expect(item.warnings).toEqual([]);
  }
});

test('pastes native HTML, Markdown, selected URL and literal code, undoing and saving stable version 2 blocks', async ({ page }, testInfo) => {
  const { accessToken } = await signInThroughUi(page, testInfo);
  const api = createCredentialSafeApiClient(new URL(page.url()).origin, accessToken);
  await page.getByRole('button', { name: 'Create new page', exact: true }).click();
  await expect(page).toHaveURL(/\/documents\/[0-9a-f-]{36}$/);
  const documentId = new URL(page.url()).pathname.split('/').at(-1)!;
  await page.getByRole('textbox', { name: '页面标题' }).fill(`Clipboard ${randomUUID()}`);
  await expect(page.getByLabel('Save status')).toHaveText(/已保存/);
  const ids = { paragraph: randomUUID(), code: randomUUID(), tail: randomUUID() };
  const current = await (await api.get(`/api/v1/documents/${documentId}`)).json<{ revision: number }>();
  expect((await api.patch(`/api/v1/documents/${documentId}`, { data: { baseRevision: current.revision, contentSchemaVersion: 2, content: { type: 'doc', content: [
    { type: 'paragraph', attrs: { blockId: ids.paragraph }, content: [{ type: 'text', text: '链接文字' }] },
    { type: 'codeBlock', attrs: { blockId: ids.code, language: 'java' }, content: [{ type: 'text', text: 'old code' }] },
    { type: 'paragraph', attrs: { blockId: ids.tail }, content: [{ type: 'text', text: '末尾' }] },
  ] } } })).ok()).toBe(true);
  await page.reload();
  const editor = page.getByRole('textbox', { name: 'Document editor' });
  const paragraph = editor.locator(`[data-blockid="${ids.paragraph}"]`);
  await expect(paragraph).toHaveText('链接文字');
  await writeNativeClipboard(page, 'https://example.test/selected');
  await paragraph.click({ clickCount: 3 });
  await expect.poll(() => editor.evaluate(el => { const e = (el as HTMLElement & { editor: Editor }).editor; return e.state.doc.textBetween(e.state.selection.from, e.state.selection.to); })).toBe('链接文字');
  await page.keyboard.press('ControlOrMeta+v');
  await expect(paragraph.getByRole('link')).toHaveText('链接文字');
  await expect(paragraph.getByRole('link')).toHaveAttribute('href', 'https://example.test/selected');

  const code = editor.getByRole('group', { name: '代码块' }).locator('pre > code');
  await writeNativeClipboard(page, '# literal\n- item', '<p><strong>wrong</strong></p>');
  await code.click({ clickCount: 3 });
  await expect.poll(() => editor.evaluate(el => { const e = (el as HTMLElement & { editor: Editor }).editor; return e.state.doc.textBetween(e.state.selection.from, e.state.selection.to); })).toBe('old code');
  await page.keyboard.press('ControlOrMeta+v');
  await expect(code).toHaveText('# literal\n- item');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(code).toHaveText('old code');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(code).toHaveText('# literal\n- item');

  const tail = editor.locator(`[data-blockid="${ids.tail}"]`);
  await writeNativeClipboard(page, '\n\n# Imported heading\n\n- [x] done\n- [ ] todo\n\n> Quote\n\n---\n\n```java\nclass Note {}\n```');
  await tail.click();
  await expect.poll(() => editor.evaluate(el => (el as HTMLElement & { editor: Editor }).editor.state.selection.$from.parent.textContent)).toBe('末尾');
  await page.keyboard.press('End'); await page.keyboard.press('ControlOrMeta+v');
  await expect(editor.locator('h1')).toHaveText('Imported heading');
  await expect(editor.locator('ul[data-type="taskList"] li')).toHaveCount(2);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(editor.locator('h1')).toHaveCount(0);
  await expect(tail).toHaveText('末尾');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(editor.locator('h1')).toHaveText('Imported heading');

  let remoteRequests = 0;
  await page.route('https://clipboard-resource.invalid/**', route => { remoteRequests += 1; return route.abort(); });
  await writeNativeClipboard(page, '网页 重点 链接\n第一项\n第二项\nunsafe远程图', richHtml);
  await tail.click();
  await expect.poll(() => editor.evaluate(el => (el as HTMLElement & { editor: Editor }).editor.state.selection.$from.parent.textContent)).toBe('末尾');
  await page.keyboard.press('End'); await page.keyboard.press('Enter');
  await page.keyboard.press('ControlOrMeta+v');
  await expect(editor.locator('strong').filter({ hasText: '重点' })).toHaveCount(1);
  await expect(editor).toContainText('远程图');
  expect(await editor.innerHTML()).not.toMatch(/<script|onclick=|onerror=|javascript:|<img/);
  expect(remoteRequests).toBe(0);
  await expect(page.getByLabel('Save status')).toHaveText(/已保存/);
  const saved = await (await api.get(`/api/v1/documents/${documentId}`)).json<{ content: EditorDocument; contentSchemaVersion: number }>();
  expect(saved.contentSchemaVersion).toBe(2);
  const blocks = (node: EditorBlock): EditorBlock[] => [node, ...(node.content ?? []).flatMap(blocks)];
  const savedIds = blocks(saved.content).flatMap(node => node.attrs?.blockId ? [node.attrs.blockId] : []);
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


test('native internal copy preserves callout and checked tasks with fresh pasted block identities', async ({ page }, testInfo) => {
  const { accessToken } = await signInThroughUi(page, testInfo);
  const api = createCredentialSafeApiClient(new URL(page.url()).origin, accessToken);
  await page.getByRole('button', { name: 'Create new page', exact: true }).click();
  await expect(page).toHaveURL(/\/documents\/[0-9a-f-]{36}$/);
  const documentId = new URL(page.url()).pathname.split('/').at(-1)!;
  await page.getByRole('textbox', { name: '页面标题' }).fill(`Internal clipboard ${randomUUID()}`);
  await expect(page.getByLabel('Save status')).toHaveText(/已保存/);
  const ids = Array.from({ length: 8 }, () => randomUUID());
  const current = await (await api.get(`/api/v1/documents/${documentId}`)).json<{ revision: number }>();
  const content: EditorDocument = { type: 'doc', content: [
    { type: 'callout', attrs: { blockId: ids[0], kind: 'warning' }, content: [{ type: 'paragraph', attrs: { blockId: ids[1] }, content: [{ type: 'text', text: 'Own warning' }] }] },
    { type: 'taskList', attrs: { blockId: ids[2] }, content: [
      { type: 'taskItem', attrs: { blockId: ids[3], checked: true }, content: [{ type: 'paragraph', attrs: { blockId: ids[4] }, content: [{ type: 'text', text: 'Done task' }] }] },
      { type: 'taskItem', attrs: { blockId: ids[5], checked: false }, content: [{ type: 'paragraph', attrs: { blockId: ids[6] }, content: [{ type: 'text', text: 'Todo task' }] }] },
    ] },
    { type: 'paragraph', attrs: { blockId: ids[7] }, content: [{ type: 'text', text: 'Paste here' }] },
  ] };
  expect((await api.patch(`/api/v1/documents/${documentId}`, { data: { baseRevision: current.revision, contentSchemaVersion: 2, content } })).ok()).toBe(true);
  await page.reload();
  const editor = page.getByRole('textbox', { name: 'Document editor' });
  const tail = editor.locator(`[data-blockid="${ids[7]}"]`);
  await expect(tail).toHaveText('Paste here');
  await prepareNativeClipboard(page);
  await tail.click();
  await page.keyboard.press('ControlOrMeta+a');
  await expect.poll(() => editor.evaluate(el => {
    const e = (el as HTMLElement & { editor: Editor }).editor;
    return e.state.selection.from === 0 && e.state.selection.to === e.state.doc.content.size;
  })).toBe(true);
  await page.keyboard.press('ControlOrMeta+c');
  // Select and collapse natively, then wait for both DOM and PM to observe it.
  await tail.click({ clickCount: 3 });
  await expect.poll(() => editor.evaluate(el => {
    const e = (el as HTMLElement & { editor: Editor }).editor;
    return e.state.doc.textBetween(e.state.selection.from, e.state.selection.to);
  })).toBe('Paste here');
  await page.keyboard.press('ArrowRight');
  await expectCaretAtParagraphEnd(editor, ids[7]!, 'Paste here');
  await page.keyboard.press('End');
  await expectCaretAtParagraphEnd(editor, ids[7]!, 'Paste here');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ControlOrMeta+v');
  const pasteHere = editor.locator('p').filter({ hasText: /^Paste here$/ });
  await expect(pasteHere).toHaveCount(2);
  for (const text of ['Own warning', 'Done task', 'Todo task']) await expect(editor.locator('p').filter({ hasText: new RegExp(`^${text}$`) })).toHaveCount(2);
  const callouts = editor.getByRole('group', { name: '提示块' });
  await expect(callouts).toHaveCount(2);
  await expect(callouts.nth(1)).toHaveAttribute('data-callout-kind', 'warning');
  await expect(editor.locator('ul[data-type="taskList"] > li')).toHaveCount(4);
  expect(await editor.locator('ul[data-type="taskList"] > li').evaluateAll(items => items.map(item => item.getAttribute('data-checked')))).toEqual(['true', 'false', 'true', 'false']);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(callouts).toHaveCount(1);
  await expect(pasteHere).toHaveCount(1);
  for (const text of ['Own warning', 'Done task', 'Todo task']) await expect(editor.locator('p').filter({ hasText: new RegExp(`^${text}$`) })).toHaveCount(1);
  await expect(editor.locator('ul[data-type="taskList"] > li')).toHaveCount(2);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(callouts).toHaveCount(2);
  await expect(page.getByLabel('Save status')).toHaveText(/已保存/);
  const saved = await (await api.get(`/api/v1/documents/${documentId}`)).json<{ content: EditorDocument; contentSchemaVersion: number }>();
  const collectIds = (node: EditorBlock): unknown[] => [node.attrs?.blockId, ...(node.content ?? []).flatMap(collectIds)].filter(Boolean);
  const savedIds = collectIds(saved.content);
  const collectText = (node: EditorBlock): string[] => [node.text ?? '', ...(node.content ?? []).flatMap(collectText)].filter(Boolean);
  expect(collectText(saved.content)).toEqual(['Own warning', 'Done task', 'Todo task', 'Paste here', 'Own warning', 'Done task', 'Todo task', 'Paste here']);
  expect(saved.content.content?.filter(node => node.type === 'paragraph' && node.content?.map(child => child.text ?? '').join('') === 'Paste here')).toHaveLength(2);
  expect(saved.contentSchemaVersion).toBe(2);
  for (const id of ids) expect(savedIds.filter(savedId => savedId === id)).toHaveLength(1);
  expect(new Set(savedIds).size).toBe(savedIds.length);
  expect(saved.content.content?.filter(node => node.type === 'callout')).toHaveLength(2);
  expect(saved.content.content?.filter(node => node.type === 'taskList').map(node => node.content?.map(item => item.attrs?.checked))).toEqual([[true, false], [true, false]]);
  await page.reload();
  await expect(callouts).toHaveCount(2);
  await expect(editor.locator('ul[data-type="taskList"] > li')).toHaveCount(4);
  await expect(pasteHere).toHaveCount(2);
  await page.screenshot({ path: testInfo.outputPath('internal-clipboard-saved.png') });
  await writeFile(testInfo.outputPath('internal-canonical-content.json'), JSON.stringify(saved, null, 2));
});
