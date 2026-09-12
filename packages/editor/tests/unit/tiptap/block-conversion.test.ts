// @vitest-environment jsdom
import { Editor } from '@tiptap/core';
import { afterEach, describe, expect, it } from 'vitest';
import { type EditorDocument, createEditorExtensions, NodeRangeSelection, parseEditorDocument } from '../../../src';
let editor: Editor;
afterEach(() => editor?.destroy());
const p = (id: string) => ({
  type: 'paragraph',
  attrs: { blockId: id },
  content: [{ type: 'text', text: id, marks: [{ type: 'bold' }] }],
});
function setup() {
  editor = new Editor({
    extensions: createEditorExtensions(),
    content: { type: 'doc', content: [p('one'), p('two'), p('end')] },
  });
  editor.view.dispatch(editor.state.tr.setSelection(NodeRangeSelection.create(editor.state.doc, 0, 10, 0)));
}
describe('batch block conversion', () => {
  it('converts a selected range to tasks, preserves formatting and IDs, and undoes once', () => {
    setup();
    const before = editor.getJSON() as EditorDocument;
    expect(editor.commands).toHaveProperty('convertSelectedBlocks');
    expect(editor.commands.convertSelectedBlocks('taskList')).toBe(true);
    const list = (editor.getJSON() as EditorDocument).content![0]!;
    expect(list.type).toBe('taskList');
    expect(list.content?.map(item => item.content?.[0]?.attrs?.blockId)).toEqual(['one', 'two']);
    expect(list.content?.[0]?.content?.[0]?.content?.[0]?.marks).toEqual([{ type: 'bold' }]);
    expect(() => parseEditorDocument(editor.getJSON() as EditorDocument)).not.toThrow();
    editor.commands.undo();
    expect(editor.getJSON() as EditorDocument).toEqual(before);
    editor.commands.redo();
    expect((editor.getJSON() as EditorDocument).content![0]!.type).toBe('taskList');
  });
  it('duplicates and deletes the entire selected range with one-step undo', () => {
    setup();
    const before = editor.getJSON() as EditorDocument;
    expect(editor.commands).toHaveProperty('duplicateSelectedBlocks');
    editor.commands.duplicateSelectedBlocks();
    expect((editor.getJSON() as EditorDocument).content!.map(node => node.content?.[0]?.text)).toEqual([
      'one',
      'two',
      'one',
      'two',
      'end',
    ]);
    expect(() => parseEditorDocument(editor.getJSON() as EditorDocument)).not.toThrow();
    editor.commands.undo();
    expect(editor.getJSON() as EditorDocument).toEqual(before);
    editor.commands.deleteSelectedBlocks();
    expect(editor.getText()).toBe('end');
    editor.commands.undo();
    expect(editor.getJSON() as EditorDocument).toEqual(before);
  });
  it('converts selected items out of a list without changing unselected siblings', () => {
    setup();
    expect(editor.commands).toHaveProperty('convertSelectedBlocks');
    editor.commands.convertSelectedBlocks('bulletList');
    const list = editor.state.doc.firstChild!;
    const firstItem = list.firstChild!;
    editor.view.dispatch(
      editor.state.tr.setSelection(NodeRangeSelection.create(editor.state.doc, 1, 1 + firstItem.nodeSize, 1)),
    );
    editor.commands.convertSelectedBlocks('heading', 2);
    expect((editor.getJSON() as EditorDocument).content![0]).toMatchObject({
      type: 'heading',
      attrs: { blockId: 'one', level: 2 },
    });
    expect((editor.getJSON() as EditorDocument).content![1]?.type).toBe('bulletList');
    expect((editor.getJSON() as EditorDocument).content![1]?.content?.[0]?.content?.[0]?.attrs?.blockId).toBe('two');
    expect(() => parseEditorDocument(editor.getJSON() as EditorDocument)).not.toThrow();
  });
});

it('keeps nested lists when switching list type and refuses to discard embedded media', () => {
  setup();
  editor.commands.setContent({
    type: 'doc',
    content: [
      {
        type: 'bulletList',
        attrs: { blockId: 'list' },
        content: [
          {
            type: 'listItem',
            attrs: { blockId: 'item' },
            content: [
              p('parent'),
              {
                type: 'bulletList',
                attrs: { blockId: 'nested' },
                content: [{ type: 'listItem', attrs: { blockId: 'nested-item' }, content: [p('child')] }],
              },
            ],
          },
        ],
      },
      p('end'),
    ],
  });
  editor.commands.setNodeSelection(0);
  expect(editor.commands.convertSelectedBlocks('taskList')).toBe(true);
  expect(JSON.stringify(editor.getJSON())).toContain('nested-item');
  expect(() => parseEditorDocument(editor.getJSON())).not.toThrow();
  editor.commands.setContent({
    type: 'doc',
    content: [
      {
        type: 'assetImage',
        attrs: {
          blockId: 'image',
          assetId: '00000000-0000-4000-8000-000000000002',
          filename: 'image.png',
          mimeType: 'image/png',
          size: 12,
        },
      },
      p('end'),
    ],
  });
  editor.commands.setNodeSelection(0);
  const before = editor.getJSON();
  expect(editor.commands.convertSelectedBlocks('paragraph')).toBe(false);
  expect(editor.getJSON()).toEqual(before);
});

it('undoes a conversion at the end of a document including its trailing paragraph', async () => {
  editor = new Editor({
    extensions: createEditorExtensions(),
    content: { type: 'doc', content: [p('one'), p('two')] },
  });
  const before = editor.getJSON();
  editor.view.dispatch(
    editor.state.tr.setSelection(NodeRangeSelection.create(editor.state.doc, 0, editor.state.doc.content.size, 0)),
  );
  editor.commands.convertSelectedBlocks('taskList');
  await new Promise(resolve => setTimeout(resolve, 50));
  editor.commands.undo();
  expect(editor.getJSON()).toEqual(before);
});

it('refuses table growth beyond the serialized content limit before changing content', () => {
  setup();
  editor.commands.setTextSelection(1);
  expect(editor.commands.insertTable({ rows: 100, cols: 1 })).toBe(true);
  const before = editor.getJSON();
  expect(editor.can().addRowAfter()).toBe(false);
  expect(editor.commands.addRowAfter()).toBe(false);
  expect(editor.getJSON()).toEqual(before);
  expect(() => parseEditorDocument(editor.getJSON())).not.toThrow();
});
