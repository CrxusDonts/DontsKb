// @vitest-environment jsdom
import {
  createEditorExtensions,
  CURRENT_CONTENT_SCHEMA_VERSION,
  type EditorDocument,
  parseEditorDocument,
} from '@dontskb/editor';
import { Editor, type Extension } from '@tiptap/react';
import { afterEach, describe, expect, it } from 'vitest';
import { richHtml } from '../../../../../../packages/editor/tests/fixtures/markdown/samples';
import { AssetUploadController } from '../../../../src/features/assets/asset-upload-controller';
import {
  ClipboardExtension,
  INTERNAL_CLIPBOARD_MIME,
} from '../../../../src/features/editor/clipboard/clipboard-extension';
import {
  createAssetUploadExtension,
  startAssetUpload,
} from '../../../../src/features/editor/insertion/asset-upload-extension';

import { configurePlatform, getPlatform } from '../../../../src/platform/runtime';

const browserPlatform = getPlatform();
let editor: Editor;
afterEach(() => {
  configurePlatform(browserPlatform);
  editor?.destroy();
  document.body.replaceChildren();
});
const workspaceId = '00000000-0000-4000-8000-000000000001';
function setup(
  content: EditorDocument = {
    type: 'doc',
    content: [{ type: 'paragraph', attrs: { blockId: 'existing' }, content: [{ type: 'text', text: 'label' }] }],
  },
  options: { workspaceId?: string; editable?: boolean; extensions?: Extension[] } = {},
) {
  const element = document.createElement('div');
  document.body.append(element);
  editor = new Editor({
    element,
    extensions: [
      ...createEditorExtensions(),
      ...(options.extensions ?? []),
      ClipboardExtension.configure({ workspaceId: options.workspaceId ?? workspaceId }),
    ],
    content,
    editable: options.editable ?? true,
  });
  editor.commands.setTextSelection({ from: 1, to: 6 });
}
function transfer(initial: Record<string, string> = {}, files: File[] = []) {
  const values = new Map(Object.entries(initial));
  return {
    clearData: () => values.clear(),
    getData: (type: string) => values.get(type) ?? '',
    setData: (type: string, value: string) => {
      values.set(type, value);
    },
    files,
    get types() {
      return files.length ? ['Files', ...values.keys()] : [...values.keys()];
    },
  };
}
function clipboardEvent(type: 'copy' | 'cut' | 'paste', clipboardData: ReturnType<typeof transfer>) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: clipboardData });
  editor.view.dom.dispatchEvent(event);
  return event;
}
function paste(plain: string, html = '', files: File[] = [], custom = '') {
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', {
    value: transfer(
      { 'text/plain': plain, 'text/html': html, ...(custom ? { [INTERNAL_CLIPBOARD_MIME]: custom } : {}) },
      files,
    ),
  });
  editor.view.dom.dispatchEvent(event);
  return event;
}
describe('structured clipboard', () => {
  it('copies server URLs and server clipboard identity from a desktop editor', () => {
    configurePlatform({ ...browserPlatform, kind: 'desktop', apiOrigin: 'https://server.test' });
    const targetDocumentId = '00000000-0000-4000-8000-000000000002';
    setup({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'source' },
          content: [{ type: 'internalLink', attrs: { targetDocumentId, targetBlockId: 'target', label: 'Target' } }],
        },
      ],
    });
    editor.commands.selectAll();
    const clipboard = transfer();
    clipboardEvent('copy', clipboard);
    expect(clipboard.getData('text/plain')).toContain(
      'https://server.test/documents/00000000-0000-4000-8000-000000000002?block=target',
    );
    expect(JSON.parse(clipboard.getData(INTERNAL_CLIPBOARD_MIME)).origin).toBe('https://server.test');
  });
  it('pastes multiline Markdown with one undo and keeps pre-existing block IDs', () => {
    setup();
    editor.commands.setTextSelection(6);
    paste('\n\n# Heading\n\n- [x] done\n\n```java\nclass Note {}\n```');
    expect(editor.getJSON().content?.map(n => n.type)).toEqual(
      expect.arrayContaining(['heading', 'taskList', 'codeBlock']),
    );
    expect(editor.getJSON().content?.[0]?.attrs?.blockId).toBe('existing');
    expect(parseEditorDocument(editor.getJSON())).toBeTruthy();
    editor.commands.undo();
    expect(editor.getText()).toBe('label');
  });
  it('sanitizes a real webpage sample while preserving text/list/link structure', () => {
    setup();
    paste('网页 重点 链接\n第一项\n第二项\nunsafe远程图', richHtml);
    expect(editor.getHTML()).not.toMatch(/<script|onclick|onerror|style=|javascript:|<img|data-asset/);
    expect(editor.getHTML()).toContain('<strong>重点</strong>');
    expect(editor.getHTML()).toContain('href="https://example.test/notes"');
    expect(editor.getHTML()).toContain('<ul');
    expect(editor.getText()).toContain('远程图');
    expect(editor.getText()).not.toContain('evil()');
    expect(parseEditorDocument(editor.getJSON())).toBeTruthy();
  });
  it('links selected text without changing its label and inserts literal code text', () => {
    setup();
    paste('https://example.test/notes');
    expect(editor.getText()).toBe('label');
    expect(editor.getJSON().content?.[0]?.content?.[0]?.marks?.[0]?.attrs?.href).toBe('https://example.test/notes');
    editor.commands.setCodeBlock();
    editor.commands.setTextSelection({ from: 1, to: 6 });
    paste('# literal\n- item', '<b>wrong</b>');
    expect(editor.state.doc.firstChild?.textContent).toBe('# literal\n- item');
    expect(editor.getJSON().content?.[0]?.type).toBe('codeBlock');
  });
  it('does not claim file clipboard events or perform conversions during composition', () => {
    setup();
    const plugin = editor.state.plugins.find(p => p.props.handleDOMEvents?.compositionstart && p.props.handlePaste);
    expect(plugin).toBeDefined();
    const handler = plugin!.props.handlePaste!;
    const event = {
      clipboardData: {
        files: [new File(['image'], 'x.png', { type: 'image/png' })],
        types: ['Files'],
        getData: () => '# bad',
      },
    } as unknown as ClipboardEvent;
    expect(handler.call(plugin!, editor.view, event, editor.state.selection.content())).toBe(false);
    editor.view.dom.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '中' }));
    const duringComposition = {
      ...event,
      clipboardData: { ...event.clipboardData, files: [], types: ['text/plain'] },
    } as unknown as ClipboardEvent;
    expect(handler.call(plugin!, editor.view, duringComposition, editor.state.selection.content())).toBe(false);
    expect(editor.getText()).toBe('label');
  });
  it('preserves validated callout/task structure while discarding source IDs and unsafe attributes', () => {
    setup();
    editor.commands.setTextSelection(6);
    paste(
      'Watch out\nDone\nTodo',
      '<aside data-callout-kind="warning" data-blockid="source-callout" onclick="evil()"><p data-blockid="source-p" style="color:red">Watch out</p></aside><ul data-type="taskList" data-blockid="source-list"><li data-type="taskItem" data-checked="true" data-blockid="source-item"><label><input type="checkbox" checked><span></span></label><div><p>Done</p></div></li><li data-type="taskItem" data-checked="false"><div><p>Todo</p></div></li></ul>',
    );
    const content = parseEditorDocument(editor.getJSON());
    expect(content.content?.find(node => node.type === 'callout')?.attrs?.kind).toBe('warning');
    expect(content.content?.find(node => node.type === 'taskList')?.content?.map(node => node.attrs?.checked)).toEqual([
      true,
      false,
    ]);
    expect(editor.getHTML()).not.toMatch(/source-|onclick|style=/);
    expect(content.content?.[0]?.attrs?.blockId).toBe('existing');
    editor.commands.undo();
    expect(editor.getText()).toBe('label');
  });
  it('does not trust arbitrary callout kinds or task attributes on unrelated elements', () => {
    setup();
    paste(
      'readable',
      '<aside data-callout-kind="evil"><p>readable</p></aside><p data-type="taskItem" data-checked="true">ordinary</p>',
    );
    expect(editor.getJSON().content?.some(node => node.type === 'callout' || node.type === 'taskItem')).toBe(false);
    expect(editor.getText()).toContain('readable');
    expect(editor.getText()).toContain('ordinary');
  });

  it('copies and pastes a validated Slice with assets and internal links while assigning fresh block IDs', () => {
    const sourceIds = {
      paragraph: 'source-paragraph',
      image: 'source-image',
      attachment: 'source-attachment',
    };
    const assetId = '00000000-0000-4000-8000-000000000002';
    const targetDocumentId = '00000000-0000-4000-8000-000000000003';
    setup({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: sourceIds.paragraph },
          content: [
            { type: 'text', text: 'Go to ' },
            { type: 'internalLink', attrs: { targetDocumentId, targetBlockId: 'target-block', label: 'Target' } },
          ],
        },
        {
          type: 'assetImage',
          attrs: {
            blockId: sourceIds.image,
            assetId,
            filename: 'diagram.png',
            mimeType: 'image/png',
            size: 12,
            alt: 'Diagram',
          },
        },
        {
          type: 'attachment',
          attrs: {
            blockId: sourceIds.attachment,
            assetId,
            filename: 'notes.pdf',
            mimeType: 'application/pdf',
            size: 34,
            alt: null,
          },
        },
      ],
    });
    editor.commands.selectAll();
    const sourceBefore = editor.getJSON();
    const clipboard = transfer();
    const copied = clipboardEvent('copy', clipboard);

    expect(copied.defaultPrevented).toBe(true);
    expect(clipboard.getData('text/html')).toContain('data-dontskb-clipboard');
    expect(clipboard.getData('text/html')).not.toMatch(/(?:token|signature|authorization|x-amz-credential)/i);
    expect(clipboard.getData(INTERNAL_CLIPBOARD_MIME)).not.toBe('');
    expect(clipboard.getData('text/plain')).toContain('Diagram');
    expect(clipboard.getData('text/plain')).toContain('notes.pdf');
    expect(clipboard.getData('text/plain')).toContain(
      `${window.location.origin}/documents/${targetDocumentId}?block=target-block`,
    );
    expect(editor.getJSON()).toEqual(sourceBefore);

    editor.destroy();
    setup({
      type: 'doc',
      content: [{ type: 'paragraph', attrs: { blockId: 'destination' }, content: [{ type: 'text', text: 'Paste:' }] }],
    });
    editor.commands.setTextSelection(7);
    clipboardEvent('paste', clipboard);

    const pasted = parseEditorDocument(editor.getJSON());
    expect(pasted.content?.find(node => node.type === 'assetImage')?.attrs).toMatchObject({
      assetId,
      filename: 'diagram.png',
    });
    expect(pasted.content?.find(node => node.type === 'attachment')?.attrs).toMatchObject({
      assetId,
      filename: 'notes.pdf',
    });
    const internalLink = pasted.content?.flatMap(node => node.content ?? []).find(node => node.type === 'internalLink');
    expect(internalLink?.attrs).toEqual({ targetDocumentId, targetBlockId: 'target-block', label: 'Target' });
    const pastedIds = JSON.stringify(pasted);
    for (const sourceId of Object.values(sourceIds)) expect(pastedIds).not.toContain(sourceId);
  });

  it('keeps partial-selection open depths and uses the HTML marker when custom MIME is unavailable', () => {
    setup({
      type: 'doc',
      content: [
        { type: 'paragraph', attrs: { blockId: 'source' }, content: [{ type: 'text', text: 'before selected after' }] },
      ],
    });
    editor.commands.setTextSelection({ from: 8, to: 16 });
    const clipboard = transfer();
    clipboardEvent('copy', clipboard);
    const payload = JSON.parse(clipboard.getData(INTERNAL_CLIPBOARD_MIME)) as {
      slice: { openStart: number; openEnd: number };
    };
    expect(payload.slice).toMatchObject({ openStart: 1, openEnd: 1 });

    const htmlOnly = transfer({
      'text/plain': clipboard.getData('text/plain'),
      'text/html': clipboard.getData('text/html'),
    });
    editor.destroy();
    setup({
      type: 'doc',
      content: [{ type: 'paragraph', attrs: { blockId: 'destination' }, content: [{ type: 'text', text: 'A B' }] }],
    });
    editor.commands.setTextSelection(3);
    clipboardEvent('paste', htmlOnly);
    expect(editor.getText()).toBe('A selectedB');
    expect(editor.getJSON().content?.[0]?.attrs?.blockId).toBe('destination');
  });

  it.each([
    ['another workspace', { workspaceId: '00000000-0000-4000-8000-000000000099' }],
    ['another origin', { origin: 'https://foreign.example' }],
    ['a future transport', { transportVersion: 999 }],
    ['a future content schema', { contentSchemaVersion: 999 }],
  ])('rejects %s payload and safely falls back to ordinary HTML', (_label, override) => {
    setup({
      type: 'doc',
      content: [
        {
          type: 'assetImage',
          attrs: {
            blockId: 'source-image',
            assetId: '00000000-0000-4000-8000-000000000002',
            filename: 'diagram.png',
            mimeType: 'image/png',
            size: 12,
            alt: 'Fallback diagram',
          },
        },
      ],
    });
    editor.commands.selectAll();
    const copied = transfer();
    clipboardEvent('copy', copied);
    const payload = { ...JSON.parse(copied.getData(INTERNAL_CLIPBOARD_MIME)), ...override };
    const forged = JSON.stringify(payload);
    const html = copied
      .getData('text/html')
      .replace(
        /data-dontskb-clipboard="[^"]*"/,
        `data-dontskb-clipboard="${forged.replaceAll('&', '&amp;').replaceAll('"', '&quot;')}"`,
      );

    editor.destroy();
    setup();
    paste('Fallback diagram', html, [], forged);
    expect(editor.getJSON().content?.some(node => node.type === 'assetImage')).toBe(false);
    expect(editor.getText()).toContain('Fallback diagram');
  });

  it('rejects malformed structured content rather than trusting its HTML marker', () => {
    setup();
    const malformed = JSON.stringify({
      format: 'dontskb-prosemirror-slice',
      transportVersion: 1,
      origin: window.location.origin,
      workspaceId,
      contentSchemaVersion: 2,
      slice: {
        openStart: 0,
        openEnd: 0,
        content: [{ type: 'assetImage', attrs: { blockId: 'bad', assetId: 'not-a-uuid' } }],
      },
    });
    paste(
      'safe fallback',
      `<p data-dontskb-clipboard="${malformed.replaceAll('"', '&quot;')}"><strong>safe fallback</strong></p>`,
      [],
      malformed,
    );
    expect(editor.getJSON().content?.some(node => node.type === 'assetImage')).toBe(false);
    expect(editor.getHTML()).toContain('<strong>safe fallback</strong>');
  });

  it('rejects structured nodes with attribute values outside the application content schema', () => {
    setup();
    const malformed = JSON.stringify({
      format: 'dontskb-prosemirror-slice',
      transportVersion: 1,
      origin: window.location.origin,
      workspaceId,
      contentSchemaVersion: 2,
      slice: {
        openStart: 0,
        openEnd: 0,
        content: [
          {
            type: 'heading',
            attrs: { blockId: 'bad-heading', level: 99 },
            content: [{ type: 'text', text: 'untrusted heading' }],
          },
        ],
      },
    });
    paste(
      'safe fallback heading',
      `<p data-dontskb-clipboard="${malformed.replaceAll('"', '&quot;')}"><strong>safe fallback heading</strong></p>`,
      [],
      malformed,
    );
    expect(editor.getJSON().content?.some(node => node.type === 'heading')).toBe(false);
    expect(editor.getHTML()).toContain('<strong>safe fallback heading</strong>');
  });

  it('cuts as one undoable transaction and does not cut from a readonly editor', () => {
    setup({
      type: 'doc',
      content: [
        { type: 'paragraph', attrs: { blockId: 'first' }, content: [{ type: 'text', text: 'first' }] },
        { type: 'paragraph', attrs: { blockId: 'second' }, content: [{ type: 'text', text: 'second' }] },
      ],
    });
    editor.commands.setTextSelection({ from: 1, to: 6 });
    const clipboard = transfer();
    clipboardEvent('cut', clipboard);
    expect(editor.state.doc.firstChild?.textContent).toBe('');
    expect(editor.state.doc.lastChild?.textContent).toBe('second');
    editor.commands.undo();
    expect(editor.state.doc.childCount).toBe(2);
    expect(editor.state.doc.firstChild?.textContent).toBe('first');
    expect(editor.state.doc.lastChild?.textContent).toBe('second');

    editor.setEditable(false);
    editor.commands.setTextSelection({ from: 1, to: 6 });
    const readonlyClipboard = transfer();
    const readonlyCut = clipboardEvent('cut', readonlyClipboard);
    expect(readonlyCut.defaultPrevented).toBe(false);
    expect(editor.state.doc.firstChild?.textContent).toBe('first');
    expect(editor.state.doc.lastChild?.textContent).toBe('second');
  });

  it('never transports a pending upload preview or transient upload identity on copy or cut', () => {
    const pending = new Promise<never>(() => undefined);
    const controller = new AssetUploadController(
      { upload: () => pending },
      { createObjectURL: () => 'blob:pending-preview', revokeObjectURL: () => undefined },
    );
    setup(undefined, { extensions: [createAssetUploadExtension(controller)] });
    const uploadId = startAssetUpload(
      editor,
      controller,
      new File(['pending'], 'pending-private.png', { type: 'image/png' }),
      'image',
    );
    expect(editor.view.dom.querySelector('[data-upload-id]')).not.toBeNull();
    editor.commands.selectAll();

    for (const eventType of ['copy', 'cut'] as const) {
      const clipboard = transfer();
      clipboardEvent(eventType, clipboard);
      const transported = [
        clipboard.getData('text/plain'),
        clipboard.getData('text/html'),
        clipboard.getData(INTERNAL_CLIPBOARD_MIME),
      ].join('\n');
      expect(transported).not.toContain('pending-private.png');
      expect(transported).not.toContain('blob:pending-preview');
      expect(transported).not.toContain(uploadId);
      if (eventType === 'cut') editor.commands.undo();
    }
    controller.dispose();
  });

  it('preserves hard breaks in copy and cut plaintext and pastes them literally into code blocks', () => {
    setup({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'line-break-source' },
          content: [{ type: 'text', text: '甲' }, { type: 'hardBreak' }, { type: 'text', text: '乙' }],
        },
      ],
    });
    let clipboard = transfer();
    for (const eventType of ['copy', 'cut'] as const) {
      editor.commands.selectAll();
      clipboard = transfer();
      clipboardEvent(eventType, clipboard);
      expect(clipboard.getData('text/plain')).toBe('甲\n乙');
      if (eventType === 'cut') editor.commands.undo();
    }

    editor.destroy();
    setup({
      type: 'doc',
      content: [
        {
          type: 'codeBlock',
          attrs: { blockId: 'code-target', language: null },
          content: [{ type: 'text', text: 'replace' }],
        },
      ],
    });
    editor.commands.setTextSelection({ from: 1, to: 8 });
    clipboardEvent('paste', clipboard);
    expect(editor.state.doc.firstChild?.textContent).toBe('甲\n乙');
  });

  it('preserves pasted HTML tables, strips unsafe attributes, and copies tables across editors', () => {
    setup();
    paste(
      'Name\tValue\nMinIO\tS3',
      '<table style="width:99999px"><tr><th>Name</th><th>Value</th></tr><tr><td onclick="evil()"><b>MinIO</b></td><td>S3</td></tr></table>',
    );
    const content = parseEditorDocument(editor.getJSON());
    expect(content.content?.[0]?.type).toBe('table');
    expect(editor.getHTML()).not.toContain('onclick');
    expect(editor.getHTML()).not.toContain('99999');
    editor.commands.selectAll();
    const clipboard = transfer();
    clipboardEvent('copy', clipboard);
    const originalIds = JSON.stringify(content);
    editor.destroy();
    setup();
    clipboardEvent('paste', clipboard);
    const pasted = parseEditorDocument(editor.getJSON());
    expect(pasted.content?.[0]?.type).toBe('table');
    expect(pasted.content?.[0]?.attrs?.blockId).not.toBe(content.content?.[0]?.attrs?.blockId);
    expect(JSON.stringify(pasted)).toContain('MinIO');
    expect(JSON.stringify(content)).toBe(originalIds);
    editor.commands.undo();
    expect(editor.getText()).toBe('label');
  });
});

it('preserves folded HTML and alignment with fresh identities and undo', () => {
  setup();
  editor.commands.setTextSelection(6);
  paste(
    'Summary Body',
    '<details data-blockid="source-fold"><summary style="text-align:center" data-blockid="source-summary">Summary</summary><div data-type="detailsContent"><p style="text-align:right" data-blockid="source-body">Body</p></div></details>',
  );
  const content = parseEditorDocument(editor.getJSON());
  const fold = content.content?.find(node => node.type === 'details');
  expect(fold?.content?.[0]?.attrs?.textAlign).toBe('center');
  expect(fold?.content?.[1]?.content?.[0]?.attrs?.textAlign).toBe('right');
  expect(JSON.stringify(content)).not.toContain('source-');
  editor.commands.undo();
  expect(editor.getText()).toBe('label');
});

it.each([5, 6, 7])(
  'rejects legacy v%i clipboard payloads and falls back to HTML or Markdown',
  legacyVersion => {
    setup();
    const payload = (content: unknown[]) =>
      JSON.stringify({
        format: 'dontskb-prosemirror-slice',
        transportVersion: 1,
        origin: window.location.origin,
        workspaceId,
        contentSchemaVersion: legacyVersion,
        slice: { content, openStart: 0, openEnd: 0 },
      });
    const diagram = {
      type: 'diagram',
      attrs: {
        blockId: 'copied-diagram',
        title: '架构图',
        sourceAssetId: '00000000-0000-4000-8000-000000000002',
        previewAssetId: '00000000-0000-4000-8000-000000000003',
        widthPercent: 50,
        alignment: 'center',
      },
    };
    paste(
      '架构图',
      `<p data-dontskb-clipboard="${payload([diagram]).replaceAll('"', '&quot;')}"><strong>架构图回退</strong></p>`,
      [],
      payload([diagram]),
    );
    expect(editor.getJSON().content?.some(node => node.type === 'diagram')).toBe(false);
    expect(editor.getHTML()).toContain('<strong>架构图回退</strong>');

    editor.destroy();
    setup();
    editor.commands.setTextSelection(6);
    paste(
      '## 旧版本标题',
      '',
      [],
      payload([
        { type: 'paragraph', attrs: { blockId: 'old-p', textAlign: null }, content: [{ type: 'text', text: '旧文本' }] },
      ]),
    );
    expect(editor.getJSON().content?.some(node => node.type === 'heading')).toBe(true);
    expect(editor.getText()).toContain('旧版本标题');
    expect(parseEditorDocument(editor.getJSON())).toBeTruthy();
  },
);

it('preserves clipboard text when pasting columns inside a column would be rejected', () => {
  setup();
  editor.commands.setTextSelection(2);
  editor.commands.setColumns(2);
  const payload = JSON.stringify({
    format: 'dontskb-prosemirror-slice',
    transportVersion: 1,
    origin: window.location.origin,
    workspaceId,
    contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
    slice: {
      content: [
        {
          type: 'columns',
          attrs: { blockId: 'copied-columns', ratios: [50, 50] },
          content: [
            {
              type: 'column',
              attrs: { blockId: 'copied-left' },
              content: [
                {
                  type: 'paragraph',
                  attrs: { blockId: 'copied-a', textAlign: null },
                  content: [{ type: 'text', text: '第一段' }],
                },
              ],
            },
            {
              type: 'column',
              attrs: { blockId: 'copied-right' },
              content: [
                {
                  type: 'paragraph',
                  attrs: { blockId: 'copied-b', textAlign: null },
                  content: [{ type: 'text', text: '第二段' }],
                },
              ],
            },
          ],
        },
      ],
      openStart: 0,
      openEnd: 0,
    },
  });
  paste('第一段\n第二段', '', [], payload);
  expect(editor.getText()).toContain('第一段\n第二段');
  expect(editor.getText()).toContain('label');
  expect(parseEditorDocument(editor.getJSON())).toBeTruthy();
});

it('pastes current schema diagram layout without losing dimensions', () => {
  setup();
  const diagram = {
    type: 'diagram',
    attrs: {
      blockId: 'copied-diagram',
      title: '图表',
      sourceAssetId: '00000000-0000-4000-8000-000000000002',
      previewAssetId: '00000000-0000-4000-8000-000000000003',
      widthPercent: 50,
      alignment: 'center',
    },
  };
  const payload = JSON.stringify({
    format: 'dontskb-prosemirror-slice',
    transportVersion: 1,
    origin: window.location.origin,
    workspaceId,
    contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
    slice: { content: [diagram], openStart: 0, openEnd: 0 },
  });
  paste('图表', '', [], payload);
  expect(editor.getJSON().content?.find(node => node.type === 'diagram')?.attrs).toMatchObject({
    widthPercent: 50,
    alignment: 'center',
  });
});

it('parses Markdown plaintext when clipboard HTML is only non-semantic IDE or terminal wrapper tags', () => {
  setup();
  editor.commands.setTextSelection(6);
  const markdown = '## 架构要点\n\n- **核心模块** 独立演进\n- 保留块级 ID\n\n```ts\nconst ok = true;\n```';
  const ideHtml =
    '<meta charset="utf-8"><div style="color:#d4d4d4;background:#1e1e1e;font-family:monospace"><div><span>## 架构要点</span></div><div><span>- **核心模块** 独立演进</span></div><div><span>- 保留块级 ID</span></div></div>';
  paste(markdown, ideHtml);

  const types = editor.getJSON().content?.map(node => node.type);
  expect(types).toEqual(expect.arrayContaining(['heading', 'bulletList', 'codeBlock']));
  expect(editor.getHTML()).toContain('<strong>核心模块</strong>');
  expect(parseEditorDocument(editor.getJSON())).toBeTruthy();

  editor.destroy();
  setup();
  editor.commands.setTextSelection(6);
  const terminalHtml = '<pre style="font-family:Menlo"><span># 终端标题\n\n- [ ] 待办事项</span></pre>';
  paste('# 终端标题\n\n- [ ] 待办事项', terminalHtml);
  expect(editor.getJSON().content?.map(node => node.type)).toEqual(expect.arrayContaining(['heading', 'taskList']));
});

it('keeps semantic HTML code blocks with language classes instead of re-parsing Python comments as headings', () => {
  setup();
  editor.commands.setTextSelection(6);
  paste('# python comment\nx = 1', '<pre><code class="language-python"># python comment\nx = 1</code></pre>');
  const codeBlock = editor.getJSON().content?.find(node => node.type === 'codeBlock');
  expect(codeBlock).toBeDefined();
  expect(codeBlock?.attrs?.language).toBe('python');
  expect(editor.getJSON().content?.some(node => node.type === 'heading')).toBe(false);
});
