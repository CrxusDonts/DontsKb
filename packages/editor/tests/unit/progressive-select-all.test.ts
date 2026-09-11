import { CellSelection, tableEditing } from '@tiptap/pm/tables';
import { getSchema } from '@tiptap/core';
import { AllSelection, EditorState, NodeSelection, TextSelection } from '@tiptap/pm/state';
import { describe, expect, it } from 'vitest';
import { createContentExtensions } from '../../src/tiptap/create-content-extensions';
import { nextSelectionScope } from '../../src/tiptap/progressive-select-all';
const schema = getSchema(createContentExtensions());
const p = (text: string) => schema.nodes.paragraph!.create({ blockId: text }, text ? schema.text(text) : null);
function advance(state: EditorState) {
  return state.apply(state.tr.setSelection(nextSelectionScope(state)));
}

describe('progressive select all', () => {
  it('selects the current text, then column, columns and document without mutating content', () => {
    const columns = schema.nodes.columns!.create({ blockId: 'columns', ratios: [50, 50] }, [
      schema.nodes.column!.create({ blockId: 'left' }, [p('first'), p('second')]),
      schema.nodes.column!.create({ blockId: 'right' }, p('right')),
    ]);
    const doc = schema.nodes.doc!.create(null, [columns, p('after')]);
    let state = EditorState.create({ doc, selection: TextSelection.create(doc, 4) });
    state = advance(state);
    expect(state.selection.content().content.textBetween(0, state.selection.content().content.size)).toBe('first');
    state = advance(state);
    expect((state.selection as NodeSelection).node.type.name).toBe('column');
    const deletedColumn = state.apply(state.tr.deleteSelection());
    expect(deletedColumn.doc.textContent).toContain('right');
    expect(deletedColumn.doc.textContent).not.toContain('first');
    expect(() => deletedColumn.doc.check()).not.toThrow();
    state = advance(state);
    expect((state.selection as NodeSelection).node.type.name).toBe('columns');
    state = advance(state);
    expect(state.selection).toBeInstanceOf(AllSelection);
    expect(advance(state).selection).toBeInstanceOf(AllSelection);
    expect(state.doc.toJSON()).toEqual(doc.toJSON());
  });
  it('advances beyond the full-table selection normalized by the table plugin', () => {
    const cell = schema.nodes.tableCell!;
    const row = schema.nodes.tableRow!.create(null, [cell.create(null, p('one')), cell.create(null, p('two'))]);
    const table = schema.nodes.table!.create(null, row);
    const doc = schema.nodes.doc!.create(null, [table, p('after')]);
    let state = EditorState.create({ doc, plugins: [tableEditing()], selection: TextSelection.create(doc, 4) });
    let seenCells = false;
    for (let step = 0; step < 6 && !(state.selection instanceof AllSelection); step += 1) {
      state = advance(state);
      seenCells ||= state.selection instanceof CellSelection;
    }
    expect(seenCells).toBe(true);
    expect(state.selection).toBeInstanceOf(AllSelection);
  });
  it('expands list text through its item and list', () => {
    const list = schema.nodes.bulletList!.create(null, [
      schema.nodes.listItem!.create(null, p('one')),
      schema.nodes.listItem!.create(null, p('two')),
    ]);
    const doc = schema.nodes.doc!.create(null, list);
    let state = EditorState.create({ doc, selection: TextSelection.create(doc, 4) });
    state = advance(state);
    expect(state.selection).toBeInstanceOf(TextSelection);
    state = advance(state);
    expect((state.selection as NodeSelection).node.type.name).toBe('listItem');
    state = advance(state);
    expect((state.selection as NodeSelection).node.type.name).toBe('bulletList');
    expect(advance(state).selection).toBeInstanceOf(AllSelection);
  });
  it('handles a reversed full text selection and resets naturally after moving the cursor', () => {
    const doc = schema.nodes.doc!.create(null, [p('first'), p('second')]);
    let state = EditorState.create({ doc, selection: TextSelection.create(doc, 6, 1) });
    expect(advance(state).selection).toBeInstanceOf(AllSelection);
    state = state.apply(state.tr.setSelection(TextSelection.create(doc, 9)));
    state = advance(state);
    expect([state.selection.from, state.selection.to]).toEqual([8, 14]);
  });
  it('selects complete code before the document, and handles empty blocks and selected atoms', () => {
    const code = schema.nodes.codeBlock!.create({ language: 'typescript' }, schema.text('const a = 1;\nconst b = 2;'));
    const doc = schema.nodes.doc!.create(null, [code, p(''), schema.nodes.horizontalRule!.create()]);
    let state = EditorState.create({ doc, selection: TextSelection.create(doc, 2) });
    state = advance(state);
    expect(state.selection.to).toBe(code.nodeSize - 1);
    expect(advance(state).selection).toBeInstanceOf(AllSelection);
    state = state.apply(state.tr.setSelection(TextSelection.create(doc, code.nodeSize + 1)));
    expect(advance(state).selection).toBeInstanceOf(AllSelection);
    state = state.apply(state.tr.setSelection(NodeSelection.create(doc, code.nodeSize + 2)));
    expect(advance(state).selection).toBeInstanceOf(AllSelection);
  });
});
