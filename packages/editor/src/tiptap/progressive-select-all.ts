import { CellSelection } from '@tiptap/pm/tables';
import { Extension } from '@tiptap/core';
import { AllSelection, NodeSelection, TextSelection, type EditorState, type Selection } from '@tiptap/pm/state';

/** 根据当前选区决定下一层级，不使用计时器或隐藏点击次数。 */
export function nextSelectionScope(state: EditorState): Selection {
  const { doc, selection } = state;
  if (selection instanceof AllSelection) return selection;
  const { $from, $to } = selection;
  for (let depth = $from.sharedDepth($to.pos); depth > 0; depth -= 1) {
    const node = $from.node(depth);
    // 表格行只是内部结构，不作为单独的编辑范围。
    if (node.type.name === 'tableRow') continue;
    if (selection instanceof CellSelection && ['tableCell', 'tableHeader'].includes(node.type.name)) continue;
    // 表格编辑会把整表节点选区转换为所有单元格的选区。
    if (
      node.type.name === 'table' &&
      selection instanceof CellSelection &&
      selection.isColSelection() &&
      selection.isRowSelection()
    )
      continue;
    const candidate = node.isTextblock
      ? TextSelection.create(doc, $from.start(depth), $from.end(depth))
      : NodeSelection.create(doc, $from.before(depth));
    if (
      candidate.from <= selection.from &&
      candidate.to >= selection.to &&
      (candidate.from < selection.from || candidate.to > selection.to)
    )
      return candidate;
  }
  return new AllSelection(doc);
}

export const ProgressiveSelectAll = Extension.create({
  name: 'progressiveSelectAll',
  priority: 1100,
  addKeyboardShortcuts() {
    return {
      'Mod-a': () => {
        const { editor } = this;
        if (!editor.isEditable || editor.view.composing) return false;
        const focused = editor.view.dom.ownerDocument.activeElement;
        if (
          focused instanceof HTMLElement &&
          focused !== editor.view.dom &&
          focused.closest('input, textarea, select, button, [contenteditable="false"], [role="combobox"]')
        )
          return false;
        editor.view.dispatch(editor.state.tr.setSelection(nextSelectionScope(editor.state)));
        return true;
      },
    };
  },
});
