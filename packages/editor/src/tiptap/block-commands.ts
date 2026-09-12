import { Extension, type Command } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { Fragment } from '@tiptap/pm/model';
import { liftListItem, sinkListItem } from '@tiptap/pm/schema-list';
import { EditorState, Plugin, PluginKey, TextSelection, type Transaction } from '@tiptap/pm/state';
import { convertBlockRange, duplicateBlockRange, type BlockConversion } from './block-conversion';
import { createBlockId } from './block-id';
import {
  adjacentBlockSelection,
  isNodeRangeSelection,
  NodeRangeSelection,
  selectedBlockRange,
} from './block-range-selection';

export type BlockDirection = 'up' | 'down';
export type BlockOperation =
  | { kind: 'insert'; side: 'before' | 'after' }
  | { kind: 'move'; direction: BlockDirection }
  | { kind: 'indent' }
  | { kind: 'outdent' }
  | { kind: 'convert'; type: BlockConversion; level?: number }
  | { kind: 'duplicate' }
  | { kind: 'delete' };

export function blockLink(documentId: string, blockId: string, origin: string): string {
  const url = new URL(`/documents/${encodeURIComponent(documentId)}`, origin);
  url.searchParams.set('block', blockId);
  return url.href;
}

function finish(tr: Transaction): Transaction {
  const ids = new Set<string>();
  tr.doc.descendants((node, pos) => {
    if (!('blockId' in node.attrs)) return;
    const id = node.attrs.blockId as string | null;
    if (!id || ids.has(id)) tr.setNodeMarkup(pos, undefined, { ...node.attrs, blockId: createBlockId() });
    else ids.add(id);
  });
  return closeHistory(tr).setMeta('blockTransform', true);
}

function restoreRange(
  tr: Transaction,
  firstId: unknown,
  lastId: unknown,
  backwards: boolean,
  firstChildId?: unknown,
  lastChildId?: unknown,
) {
  let from = -1;
  let to = -1;
  tr.doc.descendants((node, pos) => {
    if (node.attrs.blockId === firstId) from = pos;
    if (node.attrs.blockId === lastId) to = pos + node.nodeSize;
  });
  if (from < 0 || to < 0) {
    tr.doc.descendants((node, pos) => {
      if (from < 0 && node.attrs.blockId === firstChildId) from = pos;
      if (to < 0 && node.attrs.blockId === lastChildId) to = pos + node.nodeSize;
    });
  }
  if (from >= 0 && to > from)
    tr.setSelection(
      NodeRangeSelection.create(tr.doc, backwards ? to : from, backwards ? from : to, tr.doc.resolve(from).depth),
    );
}

function restoreTextSelection(tr: Transaction, selection: TextSelection) {
  const { $anchor, $head } = selection;
  let anchor = -1;
  let head = -1;
  tr.doc.descendants((node, pos) => {
    if (node.attrs.blockId === $anchor.parent.attrs.blockId)
      anchor = pos + 1 + Math.min($anchor.parentOffset, node.content.size);
    if (node.attrs.blockId === $head.parent.attrs.blockId)
      head = pos + 1 + Math.min($head.parentOffset, node.content.size);
  });
  if (anchor >= 0 && head >= 0) tr.setSelection(TextSelection.create(tr.doc, anchor, head));
}

/** Move an exact contiguous sibling range to a schema-valid insertion boundary. */
export function moveSelectedBlocksTo(state: EditorState, destination: number): Transaction | null {
  const range = selectedBlockRange(state);
  if (
    !range ||
    destination < 0 ||
    destination > state.doc.content.size ||
    (destination >= range.from && destination <= range.to)
  )
    return null;
  const $destination = state.doc.resolve(destination);
  const content = state.doc.slice(range.from, range.to).content;
  const index = $destination.index();
  if (!$destination.parent.canReplace(index, index, content)) return null;
  // deleteRange removes a list/callout only when its last child leaves. It
  // retains all nonempty ancestors and avoids synthesizing phantom blocks.
  const tr = state.tr.deleteRange(range.from, range.to);
  const at = tr.mapping.map(destination, destination < range.from ? -1 : 1);
  tr.insert(at, content);
  tr.setSelection(
    NodeRangeSelection.create(
      tr.doc,
      range.isBackwards ? at + content.size : at,
      range.isBackwards ? at : at + content.size,
      tr.doc.resolve(at).depth,
    ),
  );
  return finish(tr);
}

export function transformSelectedBlocks(state: EditorState, operation: BlockOperation): Transaction | null {
  const range = selectedBlockRange(state);
  if (!range) return null;
  if (operation.kind === 'convert' || operation.kind === 'duplicate') {
    const tr =
      operation.kind === 'convert'
        ? convertBlockRange(state, operation.type, operation.level)
        : duplicateBlockRange(state);
    return tr ? finish(tr) : null;
  }
  if (operation.kind === 'delete') return finish(state.tr.deleteRange(range.from, range.to));
  const originalSelection = state.selection;
  const first = state.doc.nodeAt(range.from)!;
  const last = state.doc.nodeAt(range.ranges.at(-1)!.$from.pos)!;
  if (operation.kind === 'insert') {
    const paragraph = state.schema.nodes.paragraph?.create({ blockId: createBlockId() });
    if (!paragraph) return null;
    const sibling = ['listItem', 'taskItem'].includes(first.type.name)
      ? first.type.create(
          { blockId: createBlockId(), ...(first.type.name === 'taskItem' ? { checked: false } : {}) },
          paragraph,
        )
      : paragraph;
    const at = operation.side === 'before' ? range.from : range.to;
    const $at = state.doc.resolve(at);
    if (!$at.parent.canReplace($at.index(), $at.index(), Fragment.from(sibling))) return null;
    const tr = state.tr.insert(at, sibling);
    tr.setSelection(TextSelection.near(tr.doc.resolve(at + (sibling.isTextblock ? 1 : 2))));
    return finish(tr);
  }
  if (operation.kind === 'move') {
    const adjacent = operation.direction === 'up' ? range.$from.nodeBefore : range.$to.nodeAfter;
    if (!adjacent) return null;
    const selected = state.doc.slice(range.from, range.to).content;
    const from = operation.direction === 'up' ? range.from - adjacent.nodeSize : range.from;
    const to = operation.direction === 'up' ? range.to : range.to + adjacent.nodeSize;
    const replacement =
      operation.direction === 'up'
        ? selected.append(Fragment.from(adjacent))
        : Fragment.from(adjacent).append(selected);
    const $from = state.doc.resolve(from);
    if (!$from.parent.canReplace($from.index(), state.doc.resolve(to).index(), replacement)) return null;
    const tr = state.tr.replaceWith(from, to, replacement);
    if (originalSelection instanceof TextSelection) restoreTextSelection(tr, originalSelection);
    else
      restoreRange(
        tr,
        first.attrs.blockId,
        last.attrs.blockId,
        range.isBackwards,
        first.firstChild?.attrs.blockId,
        last.lastChild?.attrs.blockId,
      );
    return finish(tr);
  }
  if (!['listItem', 'taskItem'].includes(first.type.name)) return null;
  // schema-list expects a text selection inside the items, including when the
  // UI currently holds a NodeRangeSelection around the entire sibling items.
  // The last item may end in another list, so fixed offsets can resolve to a
  // non-inline wrapper. Search the selected items for real textblock endpoints.
  let anchor: number | undefined;
  let head: number | undefined;
  state.doc.nodesBetween(range.from, range.to, (node, pos) => {
    if (node.inlineContent) {
      anchor ??= pos + 1;
      head = pos + 1 + node.content.size;
      return false;
    }
    return true;
  });
  if (anchor === undefined || head === undefined) return null;
  const selectedState = EditorState.create({
    schema: state.schema,
    doc: state.doc,
    selection: TextSelection.create(state.doc, anchor, head),
  });
  const command = operation.kind === 'indent' ? sinkListItem(first.type) : liftListItem(first.type);
  let transformed: Transaction | null = null;
  command(selectedState, next => {
    transformed = next;
  });
  if (!transformed) return null;
  const tr = state.tr;
  for (const step of (transformed as Transaction).steps) tr.step(step);
  if (originalSelection instanceof TextSelection) restoreTextSelection(tr, originalSelection);
  else
    restoreRange(
      tr,
      first.attrs.blockId,
      last.attrs.blockId,
      range.isBackwards,
      first.firstChild?.attrs.blockId,
      last.lastChild?.attrs.blockId,
    );
  return finish(tr);
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    blockCommands: {
      convertSelectedBlocks: (type: BlockConversion, level?: number) => ReturnType;
      duplicateSelectedBlocks: () => ReturnType;
      deleteSelectedBlocks: () => ReturnType;
      insertSiblingBlock: (side: 'before' | 'after') => ReturnType;
      moveSelectedBlocks: (direction: BlockDirection) => ReturnType;
      indentSelectedBlocks: () => ReturnType;
      outdentSelectedBlocks: () => ReturnType;
      selectAdjacentBlock: (direction: BlockDirection, extend: boolean) => ReturnType;
    };
  }
}

function transformCommand(operation: BlockOperation): Command {
  return ({ state, tr, dispatch, editor }) => {
    if (!editor.isEditable || editor.view.composing) return false;
    // Nested can() shares its enclosing command's chainable state/tr. A dry
    // run must see pending chain edits without writing into that transaction.
    const transformState = dispatch
      ? state
      : EditorState.create({
          schema: state.schema,
          doc: state.doc,
          selection: state.selection,
          storedMarks: state.storedMarks,
        });
    if (!dispatch && operation.kind === 'convert') {
      // Availability checks must not allocate permanent identities or run repair.
      let sequence = 0;
      return (
        convertBlockRange(transformState, operation.type, operation.level, () => `can-conversion-${sequence++}`) !==
        null
      );
    }
    const next = transformSelectedBlocks(transformState, operation);
    if (!next) return false;
    if (dispatch) {
      if (next !== tr) for (const step of next.steps) tr.step(step);
      tr.setSelection(next.selection);
      closeHistory(tr).setMeta('blockTransform', true).scrollIntoView();
    }
    return true;
  };
}

export const BlockCommands = Extension.create({
  name: 'blockCommands',
  priority: 200,
  addCommands() {
    return {
      convertSelectedBlocks: (type, level) =>
        transformCommand({ kind: 'convert', type, ...(level === undefined ? {} : { level }) }),
      duplicateSelectedBlocks: () => transformCommand({ kind: 'duplicate' }),
      deleteSelectedBlocks: () => transformCommand({ kind: 'delete' }),
      insertSiblingBlock: side => transformCommand({ kind: 'insert', side }),
      moveSelectedBlocks: direction => transformCommand({ kind: 'move', direction }),
      indentSelectedBlocks: () => transformCommand({ kind: 'indent' }),
      outdentSelectedBlocks: () => transformCommand({ kind: 'outdent' }),
      selectAdjacentBlock:
        (direction, extend) =>
        ({ state, tr, dispatch }) => {
          const selection = adjacentBlockSelection(state, direction, extend);
          if (!selection) return false;
          if (dispatch) tr.setSelection(selection);
          return true;
        },
    };
  },
  addKeyboardShortcuts() {
    const editable = () => this.editor.isEditable && !this.editor.view.composing;
    const extend = (direction: BlockDirection) =>
      editable() &&
      isNodeRangeSelection(this.editor.state.selection) &&
      this.editor.commands.selectAdjacentBlock(direction, true);
    return {
      'Mod-Shift-ArrowUp': () => editable() && this.editor.commands.moveSelectedBlocks('up'),
      'Mod-Shift-ArrowDown': () => editable() && this.editor.commands.moveSelectedBlocks('down'),
      'Shift-ArrowUp': () => extend('up'),
      'Shift-ArrowDown': () => extend('down'),
      Tab: () =>
        editable() &&
        !this.editor.isActive('table') &&
        !this.editor.isActive('codeBlock') &&
        this.editor.commands.indentSelectedBlocks(),
      'Shift-Tab': () =>
        editable() &&
        !this.editor.isActive('table') &&
        !this.editor.isActive('codeBlock') &&
        this.editor.commands.outdentSelectedBlocks(),
      Escape: () => {
        if (!editable() || this.editor.isActive('codeBlock')) return false;
        const { state, view } = this.editor;
        const selection = isNodeRangeSelection(state.selection)
          ? TextSelection.near(state.doc.resolve(state.selection.from + 1))
          : selectedBlockRange(state);
        if (!selection) return false;
        view.dispatch(state.tr.setSelection(selection));
        return true;
      },
    };
  },
});

// Normalizers may append both trailing content and fresh IDs in separate passes.
// Finish the undo group only after those canonical IDs have been assigned.
const blockHistoryKey = new PluginKey<boolean>('blockHistoryBoundary');
export const BlockHistoryBoundary = Extension.create({
  name: 'blockHistoryBoundary',
  priority: -100,
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: blockHistoryKey,
        state: {
          init: () => false,
          apply: (tr, pending) =>
            tr.getMeta(blockHistoryKey) === false ? false : tr.getMeta('blockTransform') ? true : pending,
        },
        appendTransaction: (_transactions, _old, state) => {
          if (!blockHistoryKey.getState(state)) return null;
          let missingId = false;
          state.doc.descendants(node => {
            if ('blockId' in node.attrs && !node.attrs.blockId) missingId = true;
          });
          return missingId
            ? null
            : closeHistory(state.tr).setMeta('addToHistory', false).setMeta(blockHistoryKey, false);
        },
      }),
    ];
  },
});
