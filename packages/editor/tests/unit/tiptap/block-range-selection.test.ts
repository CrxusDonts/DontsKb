// @vitest-environment jsdom
import { Editor, type JSONContent } from '@tiptap/core';
import { redoDepth, undoDepth } from '@tiptap/pm/history';
import { afterEach, describe, expect, it } from 'vitest';
import { createEditorExtensions } from '../../../src/tiptap/create-editor-extensions';
import * as api from '../../../src/index';
let editor: Editor;
afterEach(() => editor?.destroy());
const p = (id: string) => ({ type: 'paragraph', attrs: { blockId: id }, content: [{ type: 'text', text: id }] });
const li = (id: string) => ({ type: 'listItem', attrs: { blockId: id }, content: [p(`${id}-p`)] });
function setup() {
  editor = new Editor({
    extensions: createEditorExtensions(),
    content: { type: 'doc', content: [p('a'), p('b'), p('c')] },
  });
}
function key(key: string, shiftKey = false) {
  const event = new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true });
  editor.view.dom.dispatchEvent(event);
  return event.defaultPrevented;
}
describe('contiguous block selection', () => {
  it('preserves native Shift text selection until block mode, then grows and shrinks with bounded siblings', () => {
    setup();
    editor.commands.setTextSelection(4);
    expect(key('ArrowDown', true)).toBe(false);
    expect(editor.state.selection.toJSON().type).toBe('text');
    key('Escape');
    expect(editor.state.selection.toJSON().type).toBe('nodeRange');
    key('ArrowDown', true);
    expect(editor.state.selection.from).toBe(3);
    expect(editor.state.selection.to).toBe(9);
    key('ArrowUp', true);
    expect(editor.state.selection.from).toBe(3);
    expect(editor.state.selection.to).toBe(6);
    key('ArrowUp', true);
    expect(editor.state.selection.from).toBe(0);
    expect(editor.state.selection.to).toBe(6);
    key('ArrowUp', true);
    expect(editor.state.selection.from).toBe(0);
    key('Escape');
    expect(editor.state.selection.toJSON().type).toBe('text');
  });
  it('has exactly one node range extension', () => {
    setup();
    expect(editor.extensionManager.extensions.filter(e => e.name === 'nodeRange')).toHaveLength(1);
  });
  it('moves a nested pair across list parents in one undo step retaining all existing IDs', () => {
    editor = new Editor({
      extensions: createEditorExtensions(),
      content: {
        type: 'doc',
        content: [
          { type: 'bulletList', attrs: { blockId: 'left' }, content: [li('a'), li('b'), li('c')] },
          { type: 'bulletList', attrs: { blockId: 'right' }, content: [li('d')] },
          p('end'),
        ],
      },
    });
    const before = editor.getJSON() as JSONContent;
    const positions: Record<string, number> = {};
    editor.state.doc.descendants((node, at) => {
      if (node.attrs.blockId) positions[node.attrs.blockId as string] = at;
    });
    editor.commands.setNodeSelection(positions.b!);
    editor.commands.selectAdjacentBlock('down', true);
    const tr = api.moveSelectedBlocksTo(editor.state, positions.d!);
    expect(tr).not.toBeNull();
    editor.view.dispatch(tr!);
    expect((editor.getJSON() as JSONContent).content?.[0]?.content?.map(n => n.attrs?.blockId)).toEqual(['a']);
    expect((editor.getJSON() as JSONContent).content?.[1]?.content?.map(n => n.attrs?.blockId)).toEqual([
      'b',
      'c',
      'd',
    ]);
    expect(editor.state.selection.toJSON().type).toBe('nodeRange');
    editor.state.doc.check();
    editor.commands.undo();
    expect(editor.getJSON() as JSONContent).toEqual(before);
    editor.commands.redo();
    expect((editor.getJSON() as JSONContent).content?.[1]?.content?.map(n => n.attrs?.blockId)).toEqual([
      'b',
      'c',
      'd',
    ]);
  });
  it('moves the last nested item without leaving an invalid empty list wrapper', () => {
    editor = new Editor({
      extensions: createEditorExtensions(),
      content: {
        type: 'doc',
        content: [
          { type: 'bulletList', attrs: { blockId: 'left' }, content: [li('a')] },
          { type: 'bulletList', attrs: { blockId: 'right' }, content: [li('b')] },
          p('end'),
        ],
      },
    });
    const before = editor.getJSON();
    const positions: Record<string, number> = {};
    editor.state.doc.descendants((node, at) => {
      if (node.attrs.blockId) positions[node.attrs.blockId as string] = at;
    });
    editor.commands.setNodeSelection(positions.a!);
    const tr = api.moveSelectedBlocksTo(editor.state, positions.b!);
    expect(tr).not.toBeNull();
    editor.view.dispatch(tr!);
    editor.state.doc.check();
    expect((editor.getJSON() as JSONContent).content?.map(node => node.attrs?.blockId)).toEqual(['right', 'end']);
    expect((editor.getJSON() as JSONContent).content?.[0]?.content?.map(node => node.attrs?.blockId)).toEqual([
      'a',
      'b',
    ]);
    editor.commands.undo();
    expect(editor.getJSON()).toEqual(before);
  });

  it('keeps an active range unchanged through nested chained capability checks', () => {
    setup();
    editor.commands.setNodeSelection(3);
    editor.commands.selectAdjacentBlock('down', true);
    const before = editor.getJSON();
    const selection = editor.state.selection.toJSON();
    editor.commands.command(({ can }) => {
      expect(can().chain().moveSelectedBlocks('up').insertSiblingBlock('after').run()).toBe(true);
      expect(can().selectAdjacentBlock('up', true)).toBe(true);
      return true;
    });
    expect(editor.getJSON()).toEqual(before);
    expect(editor.state.selection.toJSON()).toEqual(selection);
    expect(undoDepth(editor.state)).toBe(0);
    expect(redoDepth(editor.state)).toBe(0);
  });
});
