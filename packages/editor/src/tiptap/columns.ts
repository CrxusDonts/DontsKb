import { Node, findParentNode, mergeAttributes } from '@tiptap/core';
import { Fragment } from '@tiptap/pm/model';
import { Plugin, TextSelection } from '@tiptap/pm/state';
import { createBlockId } from './block-id';

export const COLUMN_RATIO_PRESETS = {
  2: [
    [50, 50],
    [33, 67],
    [67, 33],
  ],
  3: [
    [34, 33, 33],
    [25, 50, 25],
  ],
} as const;
export function validColumnRatios(value: unknown, count: number): value is number[] {
  return (
    Array.isArray(value) &&
    value.length === count &&
    value.every(n => typeof n === 'number' && Number.isFinite(n) && n >= 15 && n <= 85) &&
    Math.abs(value.reduce((a, b) => a + b, 0) - 100) < 0.001
  );
}
/** Validates nesting separately because ProseMirror's block group is recursive. */
interface ColumnTree {
  type: string;
  attrs?: Record<string, unknown>;
  content?: readonly ColumnTree[];
}
export function validateColumns(node: ColumnTree, inside = false): boolean {
  if (
    node.type === 'columns' &&
    (inside ||
      !node.content ||
      ![2, 3].includes(node.content.length) ||
      node.content.some(child => child.type !== 'column') ||
      !validColumnRatios(node.attrs?.ratios, node.content.length))
  )
    return false;
  if (node.type === 'column' && (!inside || !node.content?.length)) return false;
  return (node.content ?? []).every(child => validateColumns(child, inside || node.type === 'columns'));
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    columns: {
      setColumns: (count: 2 | 3) => ReturnType;
      unsetColumns: () => ReturnType;
      setColumnRatios: (ratios: number[]) => ReturnType;
    };
  }
}
export const Column = Node.create({
  name: 'column',
  content: 'block+',
  isolating: true,
  parseHTML: () => [{ tag: 'div[data-column]' }],
  renderHTML: ({ HTMLAttributes }) => [
    'div',
    mergeAttributes(HTMLAttributes, { 'data-column': '', class: 'editor-column' }),
    0,
  ],
});
export const Columns = Node.create({
  name: 'columns',
  group: 'block',
  content: 'column{2,3}',
  isolating: true,
  defining: true,
  addAttributes: () => ({
    ratios: {
      default: [50, 50],
      parseHTML: element => {
        try {
          return JSON.parse(element.getAttribute('data-ratios') ?? '[50,50]');
        } catch {
          return [50, 50];
        }
      },
      renderHTML: attrs => ({ 'data-ratios': JSON.stringify(attrs.ratios) }),
    },
  }),
  parseHTML: () => [{ tag: 'div[data-columns]' }],
  renderHTML: ({ HTMLAttributes, node }) => [
    'div',
    mergeAttributes(HTMLAttributes, {
      'data-columns': '',
      class: 'editor-columns',
      style: `display:grid;grid-template-columns:${(validColumnRatios(node.attrs.ratios, node.childCount) ? node.attrs.ratios : Array(node.childCount).fill(100 / node.childCount)).map((n: number) => `${n}fr`).join(' ')}`,
    }),
    0,
  ],
  addCommands() {
    return {
      setColumns:
        count =>
        ({ state, tr, dispatch }) => {
          if (![2, 3].includes(count) || findParentNode(n => n.type.name === 'columns')(state.selection)) return false;
          const range = state.selection.$from.blockRange(state.selection.$to);
          if (!range) return false;
          const selected = state.doc.slice(range.start, range.end).content;
          let nested = false;
          selected.descendants(n => {
            if (n.type.name === 'columns') nested = true;
          });
          if (nested) return false;
          const children = [
            state.schema.nodes.column!.create({ blockId: dispatch ? createBlockId() : null }, selected),
          ];
          for (let i = 1; i < count; i++)
            children.push(
              state.schema.nodes.column!.create(
                { blockId: dispatch ? createBlockId() : null },
                state.schema.nodes.paragraph!.create({ blockId: dispatch ? createBlockId() : null }),
              ),
            );
          const wrapper = state.schema.nodes.columns!.create(
            { blockId: dispatch ? createBlockId() : null, ratios: [...COLUMN_RATIO_PRESETS[count][0]] },
            children,
          );
          if (!range.parent.canReplace(range.startIndex, range.endIndex, Fragment.from(wrapper))) return false;
          if (dispatch) {
            tr.replaceWith(range.start, range.end, wrapper);
            tr.setSelection(TextSelection.near(tr.doc.resolve(range.start + 2)));
          }
          return true;
        },
      unsetColumns:
        () =>
        ({ state, tr, dispatch }) => {
          const parent = findParentNode(n => n.type.name === 'columns')(state.selection);
          if (!parent) return false;
          let blocks = Fragment.empty;
          parent.node.forEach(column => {
            blocks = blocks.append(column.content);
          });
          if (dispatch) {
            tr.replaceWith(parent.pos, parent.pos + parent.node.nodeSize, blocks);
            tr.setSelection(TextSelection.near(tr.doc.resolve(parent.pos + 1)));
          }
          return true;
        },
      setColumnRatios:
        ratios =>
        ({ state, tr, dispatch }) => {
          const parent = findParentNode(n => n.type.name === 'columns')(state.selection);
          if (!parent || !validColumnRatios(ratios, parent.node.childCount)) return false;
          if (dispatch) tr.setNodeMarkup(parent.pos, undefined, { ...parent.node.attrs, ratios: [...ratios] });
          return true;
        },
    };
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        filterTransaction: transaction => !transaction.docChanged || validateColumns(transaction.doc.toJSON()),
      }),
    ];
  },
  addKeyboardShortcuts() {
    return {
      'Mod-Alt-2': () => this.editor.commands.setColumns(2),
      'Mod-Alt-3': () => this.editor.commands.setColumns(3),
      'Mod-Alt-0': () => this.editor.commands.unsetColumns(),
    };
  },
});
