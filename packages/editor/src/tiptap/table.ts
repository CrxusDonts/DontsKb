import type { CommandProps } from '@tiptap/core';
import { Table, TableKit } from '@tiptap/extension-table';
import { closeHistory } from '@tiptap/pm/history';
import { TableMap } from '@tiptap/pm/tables';
import type { Node } from '@tiptap/pm/model';
import type { EditorBlock } from '../content-schema';

function hasRoom({ state }: CommandProps, dimension: 'rows' | 'columns'): boolean {
  for (let depth = state.selection.$from.depth; depth > 0; depth--) {
    const node = state.selection.$from.node(depth);
    if (node.type.name === 'table') {
      const map = TableMap.get(node);
      return (dimension === 'rows' ? map.height : map.width) < 100;
    }
  }
  return false;
}
const BoundedTable = Table.extend({
  addCommands() {
    const commands = this.parent!();
    return {
      ...commands,
      insertTable: options => props => {
        const { rows = 3, cols = 3 } = options ?? {};
        return (
          Number.isSafeInteger(rows) &&
          Number.isSafeInteger(cols) &&
          rows > 0 &&
          cols > 0 &&
          rows <= 100 &&
          cols <= 100 &&
          commands.insertTable!(options)(props)
        );
      },
      mergeCells: () => props => {
        if (props.dispatch) closeHistory(props.tr);
        return commands.mergeCells!()(props);
      },
      splitCell: () => props => {
        if (props.dispatch) closeHistory(props.tr);
        if (!commands.splitCell!()(props)) return false;
        if (props.dispatch) {
          // ProseMirror copies the merged cell attrs to each new cell. Only the
          // first keeps its identity; UniqueID assigns IDs to the new cells.
          const seen = new Set<string>();
          props.tr.doc.descendants((node, pos) => {
            if (!['tableCell', 'tableHeader'].includes(node.type.name)) return;
            const id = node.attrs.blockId;
            if (id && seen.has(id)) props.tr.setNodeMarkup(pos, undefined, { ...node.attrs, blockId: null });
            else if (id) seen.add(id);
          });
        }
        return true;
      },
      addRowBefore: () => props => hasRoom(props, 'rows') && commands.addRowBefore!()(props),
      addRowAfter: () => props => hasRoom(props, 'rows') && commands.addRowAfter!()(props),
      addColumnBefore: () => props => hasRoom(props, 'columns') && commands.addColumnBefore!()(props),
      addColumnAfter: () => props => hasRoom(props, 'columns') && commands.addColumnAfter!()(props),
    };
  },
});

export const EditorTableKit = TableKit.extend({
  addExtensions() {
    return (this.parent?.() ?? []).map(extension =>
      extension.name === 'table' ? BoundedTable.configure(this.options.table || {}) : extension,
    );
  },
}).configure({
  table: { resizable: true, renderWrapper: true, cellMinWidth: 80, allowTableNodeSelection: true },
});

export function validateTableAttributes(node: EditorBlock): void {
  if (node.type !== 'tableCell' && node.type !== 'tableHeader') return;
  const { colspan = 1, rowspan = 1, colwidth = null, align = null } = node.attrs ?? {};
  for (const span of [colspan, rowspan]) {
    if (!Number.isSafeInteger(span) || (span as number) < 1 || (span as number) > 100)
      throw new Error('Invalid table span.');
  }
  if (
    colwidth !== null &&
    (!Array.isArray(colwidth) ||
      colwidth.length !== colspan ||
      colwidth.some(width => !Number.isSafeInteger(width) || width < 0 || width > 10000))
  )
    throw new Error('Invalid table column width.');
  if (align !== null && !['left', 'center', 'right'].includes(String(align)))
    throw new Error('Invalid table alignment.');
}

export function validateTableGeometry(table: Node): void {
  // Bound allocation before building the occupancy map (including row/column spans).
  if (table.childCount > 100 || table.firstChild === null) throw new Error('Invalid table size.');
  let maxWidth = 0;
  table.forEach(row => {
    let width = 0;
    row.forEach(cell => {
      width += Number(cell.attrs.colspan);
    });
    maxWidth = Math.max(maxWidth, width);
  });
  if (maxWidth > 100) throw new Error('Invalid table size.');
  const map = TableMap.get(table);
  if (map.problems?.length) throw new Error('Invalid table geometry.');
}
