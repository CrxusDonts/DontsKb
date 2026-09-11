// @vitest-environment jsdom
import { CellSelection } from '@tiptap/pm/tables';
import { Editor } from '@tiptap/core';
import { expect, it } from 'vitest';
import {
  createEditorExtensions,
  parseEditorDocument,
  extractSearchBlocks,
  toMarkdown,
  parseVersionedDocument,
  migrateEditorDocument,
  extractInternalDocumentLinks,
  extractAssetReferences,
} from '../../../src';
it('wraps selected content into searchable details and preserves alignment through serialization', () => {
  const editor = new Editor({ extensions: createEditorExtensions(), content: '<p>保留正文</p>' });
  editor.commands.setTextSelection(2);
  expect(editor.commands.setTextAlign('center')).toBe(true);
  expect(editor.commands.setDetails()).toBe(true);
  const content = parseEditorDocument(editor.getJSON());
  expect(content.content?.[0]?.type).toBe('details');
  expect(extractSearchBlocks(content).some(block => block.text.includes('保留正文'))).toBe(true);
  const result = toMarkdown(content, { assetHref: () => '', documentHref: () => '' });
  expect(result.markdown).toContain('保留正文');
  expect(result.warnings.some(warning => warning.code === 'LOSSY_FORMAT')).toBe(true);
  expect(editor.commands.unsetDetails()).toBe(true);
  expect(editor.getText()).toContain('保留正文');
  editor.destroy();
});
it('finds literal text across inline marks and replaces all in one undoable operation', () => {
  const editor = new Editor({
    extensions: createEditorExtensions(),
    content: '<p>hello <strong>world</strong> hello world</p>',
  });
  editor.commands.setSearchTerm('hello world');
  editor.commands.setReplaceTerm('你好');
  expect(editor.commands.replaceAll()).toBe(true);
  expect(editor.getText()).toBe('你好 你好');
  editor.commands.undo();
  expect(editor.getText()).toBe('hello world hello world');
  editor.destroy();
});

it('keeps folded summaries, links and assets in projections and rejects an older version label', () => {
  const content = parseEditorDocument({
    type: 'doc',
    content: [
      {
        type: 'details',
        attrs: { blockId: 'fold' },
        content: [
          {
            type: 'detailsSummary',
            attrs: { blockId: 'summary', textAlign: 'right' },
            content: [
              {
                type: 'internalLink',
                attrs: {
                  targetDocumentId: '00000000-0000-4000-8000-000000000002',
                  targetBlockId: null,
                  label: '关联页面',
                },
              },
            ],
          },
          {
            type: 'detailsContent',
            attrs: { blockId: 'body' },
            content: [
              {
                type: 'attachment',
                attrs: {
                  blockId: 'file',
                  assetId: '00000000-0000-4000-8000-000000000003',
                  filename: 'notes.txt',
                  mimeType: 'text/plain',
                  size: 10,
                },
              },
            ],
          },
        ],
      },
    ],
  });
  expect(() => parseVersionedDocument(content, 4)).toThrow(/unknown node type/);
  expect(migrateEditorDocument(content, 5)).toEqual({ content, contentSchemaVersion: 7 });
  expect(extractSearchBlocks(content)).toEqual([
    { blockId: 'summary', text: '关联页面' },
    { blockId: 'file', text: 'notes.txt' },
  ]);
  expect(extractInternalDocumentLinks(content)[0]?.sourceBlockId).toBe('summary');
  expect(extractAssetReferences(content)[0]?.blockId).toBe('file');
  const exported = toMarkdown(content, { assetHref: () => '/files/notes.txt', documentHref: () => '/pages/linked' });
  expect(exported.markdown).toContain('关联页面');
  expect(exported.markdown).toContain('notes.txt');
  const editor = new Editor({ extensions: createEditorExtensions(), content });
  editor.commands.setTextSelection(2);
  expect(editor.commands.unsetDetails()).toBe(true);
  expect(editor.getJSON().content?.[0]?.attrs).toMatchObject({ blockId: 'summary', textAlign: 'right' });
  expect(extractAssetReferences(parseEditorDocument(editor.getJSON()))[0]?.blockId).toBe('file');
  editor.commands.undo();
  expect(parseEditorDocument(editor.getJSON()).content?.[0]?.type).toBe('details');
  editor.destroy();
});
it.each(['justify', ['left'], 1])('rejects unsupported alignment %j', textAlign => {
  const content = { type: 'doc', content: [{ type: 'paragraph', attrs: { blockId: 'aligned', textAlign } }] };
  expect(() => parseEditorDocument(content)).toThrow(/alignment/);
});
it('keeps version-four content unchanged and rejects version-five alignment mislabeled as four', () => {
  const old = {
    type: 'doc',
    content: [{ type: 'paragraph', attrs: { blockId: 'old' }, content: [{ type: 'text', text: 'keep' }] }],
  };
  expect(migrateEditorDocument(old, 4)).toEqual({ content: old, contentSchemaVersion: 7 });
  expect(() =>
    parseVersionedDocument(
      { type: 'doc', content: [{ type: 'paragraph', attrs: { blockId: 'aligned', textAlign: 'center' } }] },
      4,
    ),
  ).toThrow(/unknown attribute/);
});

it('splits a merged cell into distinct identities and restores the merged content on undo', () => {
  const editor = new Editor({ extensions: createEditorExtensions(), content: '<p data-blockid="start">start</p>' });
  editor.commands.insertTable({ rows: 2, cols: 2, withHeaderRow: true });
  const positions: number[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'tableHeader') positions.push(pos);
  });
  editor.view.dispatch(
    editor.state.tr.setSelection(CellSelection.create(editor.state.doc, positions[0]!, positions[1]!)),
  );
  expect(editor.commands.mergeCells()).toBe(true);
  const merged = parseEditorDocument(editor.getJSON());
  const originalId = merged.content![0]!.content![0]!.content![0]!.attrs!.blockId;
  expect(editor.commands.splitCell()).toBe(true);
  const split = parseEditorDocument(editor.getJSON());
  const cells = split.content![0]!.content![0]!.content!;
  expect(cells).toHaveLength(2);
  expect(cells[0]!.attrs!.blockId).toBe(originalId);
  expect(cells[1]!.attrs!.blockId).not.toBe(originalId);
  editor.commands.undo();
  expect(parseEditorDocument(editor.getJSON())).toEqual(merged);
  editor.commands.redo();
  expect(parseEditorDocument(editor.getJSON())).toEqual(split);
  editor.destroy();
});
