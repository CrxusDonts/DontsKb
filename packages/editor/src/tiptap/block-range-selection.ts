import { NodeRange, NodeRangeSelection, isNodeRangeSelection } from '@tiptap/extension-node-range';
import { NodeSelection, type EditorState } from '@tiptap/pm/state';

export { NodeRangeSelection, isNodeRangeSelection };

// 保留上游的装饰和指针操作，但不接管原生文字选择快捷键。
// 键盘选择、退出和扩展范围由 BlockCommands 处理。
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
  // 列表项的首段需要和其中的嵌套列表一起操作。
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
    // 选区始终包含一个块；越过锚点时反转选区方向。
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
