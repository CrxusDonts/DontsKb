import { NodeRange, NodeRangeSelection, isNodeRangeSelection } from '@tiptap/extension-node-range';
import { NodeSelection, type EditorState } from '@tiptap/pm/state';

export { NodeRangeSelection, isNodeRangeSelection };

// Keep upstream decorations and pointer support, but never steal native text
// selection shortcuts. BlockCommands owns keyboard entry/exit and extension.
export const BlockRangeSelection = NodeRange.extend({
  addKeyboardShortcuts() {
    return {};
  },
}).configure({ key: 'Mod' });

export function selectedBlockRange(state: EditorState): NodeRangeSelection | null {
  const { selection, doc } = state;
  if (isNodeRangeSelection(selection)) return selection;
  if (selection instanceof NodeSelection && selection.node.isBlock) {
    return NodeRangeSelection.create(doc, selection.from, selection.to, selection.$from.depth);
  }
  const { $from, $to } = selection;
  let depth = $from.depth;
  // A list item's lead paragraph is manipulated together with its nested list.
  if (depth > 1 && ['listItem', 'taskItem'].includes($from.node(depth - 1).type.name)) depth -= 1;
  if (depth === 0) return null;
  if ($from.before(depth) <= $to.pos && $to.pos <= $from.after(depth)) {
    return NodeRangeSelection.create(doc, $from.before(depth), $from.after(depth), depth - 1);
  }
  return NodeRangeSelection.create(doc, selection.from, selection.to, $from.sharedDepth($to.pos));
}

export function adjacentBlockSelection(
  state: EditorState,
  direction: 'up' | 'down',
  extend: boolean,
): NodeRangeSelection | null {
  const selection = selectedBlockRange(state);
  if (!selection) return null;
  const depth = selection.$from.depth;
  const parent = selection.$from.parent;
  const start = selection.$from.start(depth);
  const end = start + parent.content.size;
  const head = selection.head;
  if (extend) {
    const next =
      direction === 'up'
        ? head > start
          ? state.doc.resolve(head).nodeBefore
          : null
        : head < end
          ? state.doc.resolve(head).nodeAfter
          : null;
    if (!next) return selection;
    const nextHead = head + (direction === 'up' ? -next.nodeSize : next.nodeSize);
    // A range always contains one block; crossing its anchor flips direction.
    if (nextHead === selection.anchor) {
      const other = direction === 'up' ? selection.$from.nodeBefore : selection.$to.nodeAfter;
      if (!other) return selection;
      return NodeRangeSelection.create(
        state.doc,
        selection.head,
        nextHead + (direction === 'up' ? -other.nodeSize : other.nodeSize),
        depth,
      );
    }
    return NodeRangeSelection.create(state.doc, selection.anchor, nextHead, depth);
  }
  const at = direction === 'up' ? selection.from : selection.to;
  const next = direction === 'up' ? selection.$from.nodeBefore : selection.$to.nodeAfter;
  if (!next) return selection;
  return NodeRangeSelection.create(
    state.doc,
    direction === 'up' ? at - next.nodeSize : at,
    direction === 'up' ? at : at + next.nodeSize,
    depth,
  );
}
