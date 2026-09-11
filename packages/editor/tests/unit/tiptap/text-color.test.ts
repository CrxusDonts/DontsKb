// @vitest-environment jsdom
import { Editor } from '@tiptap/core';
import { expect, it } from 'vitest';
import {
  createEditorExtensions,
  parseEditorDocument,
  parseVersionedDocument,
  migrateEditorDocument,
  toMarkdown,
} from '../../../src';
it('persists a bounded palette with underline and exposes Markdown loss', () => {
  const editor = new Editor({ extensions: createEditorExtensions(), content: '<p>颜色</p>' });
  editor.commands.setTextSelection({ from: 1, to: 3 });
  editor.chain().setMark('textColor', { color: '#245ea8' }).setHighlight({ color: '#dce9fa' }).toggleUnderline().run();
  const content = parseEditorDocument(editor.getJSON());
  expect(() => parseVersionedDocument(content, 3)).toThrow();
  const restored = new Editor({ extensions: createEditorExtensions(), content });
  expect(restored.getHTML()).toContain('data-text-color="#245ea8"');
  expect(restored.getHTML()).toContain('data-color="#dce9fa"');
  const result = toMarkdown(content, { assetHref: () => '', documentHref: () => '' });
  expect(result.markdown).toContain('颜色');
  expect(result.warnings.filter(w => w.code === 'LOSSY_FORMAT')).toHaveLength(3);
  restored.destroy();
  editor.destroy();
});
it('upgrades old highlights without rewriting them and rejects arbitrary CSS', () => {
  const old = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: 'old' },
        content: [{ type: 'text', text: '旧内容', marks: [{ type: 'highlight' }] }],
      },
    ],
  };
  expect(migrateEditorDocument(old, 3)).toEqual({ content: old, contentSchemaVersion: 7 });
  const invalid = structuredClone(old);
  invalid.content[0]!.content[0]!.marks = [
    { type: 'textColor', attrs: { color: 'red; background:url(https://example.com)' } } as never,
  ];
  expect(() => parseEditorDocument(invalid)).toThrow(/color/);
});
