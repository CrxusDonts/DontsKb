// @vitest-environment jsdom
import type { EditorBlock } from '../../../src/content-schema';
import { Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { expect, it } from 'vitest';
import { createEditorExtensions } from '../../../src/tiptap/create-editor-extensions';
import { Column, Columns, validateColumns, validColumnRatios } from '../../../src/tiptap/columns';
function create() {
  const base = createEditorExtensions();
  return new Editor({
    extensions: [...base.filter(extension => !['columns', 'column'].includes(extension.name)), Columns, Column],
    content: {
      type: 'doc',
      content: [{ type: 'paragraph', attrs: { blockId: 'original' }, content: [{ type: 'text', text: '保留正文' }] }],
    },
  });
}
it('wraps in three editable columns and unwraps all blocks with identities intact; undo restores columns', () => {
  const editor = create();
  editor.commands.setTextSelection(2);
  expect(editor.commands.setColumns(3)).toBe(true);
  const columns = editor.getJSON().content![0]! as EditorBlock;
  const trailing = editor.getJSON().content!.slice(1);
  expect(columns.content).toHaveLength(3);
  expect(columns.content![0]!.content![0]!.attrs!.blockId).toBe('original');
  expect(columns.content![1]!.content![0]!.type).toBe('paragraph');
  expect(editor.commands.setColumns(2)).toBe(false);
  editor.view.dispatch(closeHistory(editor.state.tr));
  expect(editor.commands.unsetColumns()).toBe(true);
  expect(editor.getJSON().content).toEqual([...columns.content!.flatMap(column => column.content!), ...trailing]);
  expect(editor.getText()).toContain('保留正文');
  expect(editor.commands.undo()).toBe(true);
  expect(editor.getJSON().content![0]!.type).toBe('columns');
  editor.destroy();
});
it('rejects invalid ratios and nested columns', () => {
  const editor = create();
  editor.commands.setTextSelection(2);
  editor.commands.setColumns(2);
  expect(editor.commands.setColumnRatios([10, 90])).toBe(false);
  expect(editor.commands.setColumnRatios([30, 70])).toBe(true);
  expect(editor.getJSON().content![0]!.attrs!.ratios).toEqual([30, 70]);
  expect(validColumnRatios([50, Number.NaN], 2)).toBe(false);
  expect(
    validateColumns({
      type: 'columns',
      attrs: { ratios: [50, 50] },
      content: [
        { type: 'column', content: [{ type: 'columns' }] },
        { type: 'column', content: [{ type: 'paragraph' }] },
      ],
    }),
  ).toBe(false);
  editor.destroy();
});
