// @vitest-environment jsdom
import { Editor, type CanCommands, type JSONContent } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { redoDepth, undoDepth } from '@tiptap/pm/history';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEditorExtensions } from '../../../src/tiptap/create-editor-extensions';
import * as publicApi from '../../../src/index';

const p = (id: string): JSONContent => ({
  type: 'paragraph',
  attrs: { blockId: id },
  content: [{ type: 'text', text: id }],
});
const item = (id: string, task = false): JSONContent => ({
  type: task ? 'taskItem' : 'listItem',
  attrs: { blockId: id, ...(task ? { checked: true } : {}) },
  content: [p(`${id}-text`)],
});
let editor: Editor;
afterEach(() => editor?.destroy());
function setup(content: JSONContent[]) {
  editor = new Editor({ extensions: createEditorExtensions(), content: { type: 'doc', content } });
  return editor;
}
function pos(id: string) {
  let found = -1;
  editor.state.doc.descendants((node, at) => {
    if (node.attrs.blockId === id) found = at;
  });
  return found;
}
function ids() {
  const result: string[] = [];
  editor.state.doc.descendants(node => {
    if (node.attrs.blockId) result.push(node.attrs.blockId as string);
  });
  return result;
}
function select(from: string, to = from) {
  editor.commands.setNodeSelection(pos(from));
  if (to !== from) editor.commands.selectAdjacentBlock('down', true);
}

describe('block commands', () => {
  it('uses inline selection endpoints when the last selected item ends in a nested list', () => {
    setup([
      {
        type: 'bulletList',
        attrs: { blockId: 'list' },
        content: [
          item('a'),
          item('b'),
          {
            ...item('c'),
            content: [p('c-text'), { type: 'bulletList', attrs: { blockId: 'nested' }, content: [item('d')] }],
          },
        ],
      },
      p('end'),
    ]);
    const before = editor.getJSON();
    select('b', 'c');
    const create = vi.spyOn(TextSelection, 'create');
    try {
      expect(editor.commands.indentSelectedBlocks()).toBe(true);
      for (const [doc, anchor, head = anchor] of create.mock.calls) {
        expect(doc.resolve(anchor).parent.inlineContent).toBe(true);
        expect(doc.resolve(head).parent.inlineContent).toBe(true);
      }
      expect(create).toHaveBeenCalled();
      expect(() => editor.state.doc.check()).not.toThrow();
      expect(ids()).toEqual(expect.arrayContaining(['a', 'b', 'c', 'd', 'nested']));
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getJSON()).toEqual(before);
    } finally {
      create.mockRestore();
    }
  });
  it.each(['before', 'after'] as const)(
    'inserts a new sibling %s without touching existing IDs, undoing once',
    side => {
      setup([p('a'), p('b')]);
      const before = editor.getJSON() as JSONContent;
      select('a');
      expect(editor.commands.insertSiblingBlock(side)).toBe(true);
      expect((editor.getJSON() as JSONContent).content?.[side === 'before' ? 1 : 0]?.attrs?.blockId).toBe('a');
      expect(ids()).toEqual(expect.arrayContaining(['a', 'b']));
      expect(new Set(ids()).size).toBe(3);
      expect(editor.state.selection.$from.parent.type.name).toBe('paragraph');
      editor.commands.undo();
      expect(editor.getJSON() as JSONContent).toEqual(before);
      editor.commands.redo();
      expect(ids()).toHaveLength(3);
    },
  );
  it('moves a contiguous pair as one transaction with every ID and range preserved', () => {
    setup([p('a'), p('b'), p('c')]);
    const before = editor.getJSON() as JSONContent;
    select('b', 'c');
    expect(editor.commands.moveSelectedBlocks('up')).toBe(true);
    expect(ids()).toEqual(['b', 'c', 'a']);
    expect(editor.state.selection.toJSON()).toMatchObject({ type: 'nodeRange', anchor: 0, head: 6 });
    editor.commands.undo();
    expect(editor.getJSON() as JSONContent).toEqual(before);
    editor.commands.redo();
    expect(ids()).toEqual(['b', 'c', 'a']);
  });
  it.each([false, true])(
    'indents and outdents selected list items (task=%s) preserving descendants and one-step undo',
    task => {
      setup([
        {
          type: task ? 'taskList' : 'bulletList',
          attrs: { blockId: 'list' },
          content: [item('a', task), item('b', task), item('c', task)],
        },
        p('end'),
      ]);
      const before = editor.getJSON() as JSONContent;
      const originalIds = ids();
      select('b', 'c');
      expect(editor.commands.indentSelectedBlocks()).toBe(true);
      const nested = (editor.getJSON() as JSONContent).content?.[0]?.content?.[0]?.content?.[1];
      expect(nested?.content?.map(node => node.attrs?.blockId)).toEqual(['b', 'c']);
      expect(ids()).toEqual(expect.arrayContaining(originalIds));
      expect(new Set(ids()).size).toBe(ids().length);
      const indented = editor.getJSON() as JSONContent;
      editor.commands.undo();
      expect(editor.getJSON() as JSONContent).toEqual(before);
      editor.commands.redo();
      expect(editor.getJSON() as JSONContent).toEqual(indented);
      expect(editor.commands.outdentSelectedBlocks()).toBe(true);
      expect(editor.getJSON() as JSONContent).toEqual(before);
      editor.commands.undo();
      expect(editor.getJSON() as JSONContent).toEqual(indented);
    },
  );
  it('moves inside a callout and includes atom blocks without rebuilding content', () => {
    setup([
      { type: 'callout', attrs: { blockId: 'callout', kind: 'note' }, content: [p('a'), p('b')] },
      {
        type: 'attachment',
        attrs: {
          blockId: 'asset',
          assetId: '00000000-0000-4000-8000-000000000001',
          filename: 'file.pdf',
          mimeType: 'application/pdf',
          size: 1,
        },
      },
      p('end'),
    ]);
    select('b');
    expect(editor.commands.moveSelectedBlocks('up')).toBe(true);
    expect(ids().slice(0, 3)).toEqual(['callout', 'b', 'a']);
    select('asset');
    expect(editor.commands.moveSelectedBlocks('up')).toBe(true);
    expect(ids()[0]).toBe('asset');
    editor.state.doc.check();
  });
  it('rejects impossible moves and nesting without changing the document', () => {
    setup([p('a'), p('b')]);
    select('a');
    const before = editor.getJSON() as JSONContent;
    expect(editor.commands.moveSelectedBlocks('up')).toBe(false);
    expect(editor.commands.indentSelectedBlocks()).toBe(false);
    expect(editor.commands.outdentSelectedBlocks()).toBe(false);
    expect(editor.getJSON() as JSONContent).toEqual(before);
  });
  it('preserves the typing caret through list nesting and block movement', () => {
    setup([{ type: 'bulletList', attrs: { blockId: 'list' }, content: [item('a'), item('b')] }, p('end')]);
    editor.commands.setTextSelection(pos('b-text') + 3);
    expect(editor.commands.indentSelectedBlocks()).toBe(true);
    expect(editor.state.selection.toJSON().type).toBe('text');
    expect(editor.state.selection.$from.parent.attrs.blockId).toBe('b-text');
    expect(editor.state.selection.$from.parentOffset).toBe(2);
    expect(editor.commands.outdentSelectedBlocks()).toBe(true);
    expect(editor.state.selection.toJSON().type).toBe('text');
    expect(editor.commands.moveSelectedBlocks('up')).toBe(true);
    expect(editor.state.selection.$from.parent.attrs.blockId).toBe('b-text');
    expect(editor.state.selection.$from.parentOffset).toBe(2);
  });
  it('lifts a top-level item range into paragraphs with stable surviving IDs and undo', () => {
    setup([{ type: 'bulletList', attrs: { blockId: 'list' }, content: [item('a'), item('b'), item('c')] }, p('end')]);
    const before = editor.getJSON();
    select('b', 'c');
    expect(editor.commands.outdentSelectedBlocks()).toBe(true);
    expect((editor.getJSON() as JSONContent).content?.map(node => node.attrs?.blockId)).toEqual([
      'list',
      'b-text',
      'c-text',
      'end',
    ]);
    expect(editor.state.selection.toJSON().type).toBe('nodeRange');
    expect(editor.state.doc.slice(editor.state.selection.from, editor.state.selection.to).content.childCount).toBe(2);
    editor.commands.undo();
    expect(editor.getJSON()).toEqual(before);
  });
  it('keeps immediately following typing in a separate undo step from insertion', () => {
    setup([p('a'), p('b')]);
    select('a');
    const before = editor.getJSON();
    editor.commands.insertSiblingBlock('after');
    const inserted = editor.getJSON();
    editor.commands.insertContent('typed');
    editor.commands.undo();
    expect(editor.getJSON()).toEqual(inserted);
    editor.commands.undo();
    expect(editor.getJSON()).toEqual(before);
  });
  it('creates an encoded link to the existing block navigation route', () => {
    expect(publicApi.blockLink('doc-id', 'block-id', 'https://kb.example')).toBe(
      'https://kb.example/documents/doc-id?block=block-id',
    );
    expect(publicApi.blockLink('a/b', 'x y', 'https://kb.example/')).toBe(
      'https://kb.example/documents/a%2Fb?block=x+y',
    );
  });
});

const capabilities: { name: string; list: boolean; check: (can: CanCommands) => boolean }[] = [
  { name: 'insert', list: false, check: can => can.insertSiblingBlock('after') },
  { name: 'move', list: false, check: can => can.moveSelectedBlocks('up') },
  { name: 'indent', list: true, check: can => can.indentSelectedBlocks() },
  { name: 'outdent', list: true, check: can => can.outdentSelectedBlocks() },
];

describe('non-dispatching block capabilities', () => {
  it.each(capabilities)(
    '$name leaves its caller document, selection and undo/redo history untouched',
    ({ list, check }) => {
      setup(
        list
          ? [{ type: 'bulletList', attrs: { blockId: 'list' }, content: [item('a'), item('b')] }, p('end')]
          : [p('a'), p('b')],
      );
      const beforeTyping = editor.getJSON();
      editor.commands.insertContent('typed');
      select('b');
      const before = editor.getJSON();
      const selection = editor.state.selection.toJSON();
      expect(undoDepth(editor.state)).toBe(1);
      expect(redoDepth(editor.state)).toBe(0);

      expect(
        editor.commands.command(({ can }) => {
          expect(check(can())).toBe(true);
          return true;
        }),
      ).toBe(true);
      expect(editor.getJSON()).toEqual(before);
      expect(editor.state.selection.toJSON()).toEqual(selection);
      expect(undoDepth(editor.state)).toBe(1);
      expect(redoDepth(editor.state)).toBe(0);
      editor.commands.undo();
      expect(editor.getJSON()).toEqual(beforeTyping);

      // Query again with an existing redo branch, which must remain available.
      select('b');
      const undoneSelection = editor.state.selection.toJSON();
      editor.commands.command(({ can }) => {
        expect(check(can())).toBe(true);
        return true;
      });
      expect(editor.getJSON()).toEqual(beforeTyping);
      expect(editor.state.selection.toJSON()).toEqual(undoneSelection);
      expect(undoDepth(editor.state)).toBe(0);
      expect(redoDepth(editor.state)).toBe(1);
      editor.commands.redo();
      expect(editor.getJSON()).toEqual(before);
    },
  );

  it('returns false for invalid contexts without mutating the enclosing transaction', () => {
    setup([p('a'), p('b')]);
    select('a');
    const before = editor.getJSON();
    const selection = editor.state.selection.toJSON();
    editor.commands.command(({ can }) => {
      expect(can().moveSelectedBlocks('up')).toBe(false);
      expect(can().indentSelectedBlocks()).toBe(false);
      expect(can().outdentSelectedBlocks()).toBe(false);
      return true;
    });
    expect(editor.getJSON()).toEqual(before);
    expect(editor.state.selection.toJSON()).toEqual(selection);
    expect(undoDepth(editor.state)).toBe(0);
    expect(redoDepth(editor.state)).toBe(0);
    editor.setEditable(false);
    editor.commands.command(({ can }) => {
      expect(can().insertSiblingBlock('after')).toBe(false);
      return true;
    });
    expect(editor.getJSON()).toEqual(before);
    expect(editor.state.selection.toJSON()).toEqual(selection);
    expect(undoDepth(editor.state)).toBe(0);
  });

  it('queries the current chained state and preserves real preceding and following commands', () => {
    setup([p('a'), p('b')]);
    const before = editor.getJSON();
    const result = editor
      .chain()
      .setTextSelection(pos('b') + 1)
      .insertSiblingBlock('before')
      .command(({ can }) => {
        expect(can().insertSiblingBlock('after')).toBe(true);
        expect(can().moveSelectedBlocks('up')).toBe(true);
        return true;
      })
      .moveSelectedBlocks('up')
      .run();
    expect(result).toBe(true);
    const content = (editor.getJSON() as JSONContent).content!;
    expect(content).toHaveLength(3);
    expect(content.slice(1).map(node => node.attrs?.blockId)).toEqual(['a', 'b']);
    expect(content[0]?.attrs?.blockId).not.toBe('a');
    expect(content[0]?.attrs?.blockId).not.toBe('b');
    editor.commands.undo();
    expect(editor.getJSON()).toEqual(before);
  });
});
