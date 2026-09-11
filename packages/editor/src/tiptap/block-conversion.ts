import type { Node } from '@tiptap/pm/model';
import { Fragment } from '@tiptap/pm/model';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { createBlockId, duplicateBlockWithFreshIds } from './block-id';
import { NodeRangeSelection, selectedBlockRange } from './block-range-selection';

export type BlockConversion = 'paragraph' | 'heading' | 'bulletList' | 'orderedList' | 'taskList' | 'blockquote';
const lists = new Set(['bulletList', 'orderedList', 'taskList']);
const wrappers = new Set([...lists, 'listItem', 'taskItem', 'blockquote']);
export function supportsBlockConversion(node: Node): boolean {
  if (['paragraph', 'heading', 'codeBlock'].includes(node.type.name)) return true;
  if (!wrappers.has(node.type.name)) return false;
  let supported = true;
  node.forEach(child => {
    supported &&= supportsBlockConversion(child);
  });
  return supported;
}

export function convertBlockRange(
  state: EditorState,
  type: BlockConversion,
  level = 1,
  generateId: () => string = createBlockId,
): Transaction | null {
  const range = selectedBlockRange(state);
  if (!range || (type === 'heading' && ![1, 2, 3].includes(level))) return null;
  const selected: Node[] = [];
  state.doc.slice(range.from, range.to).content.forEach(node => selected.push(node));
  if (!selected.length || !selected.every(supportsBlockConversion)) return null;
  const paragraphs = (nodes: Node[]): Node[] =>
    nodes.flatMap(node => {
      if (wrappers.has(node.type.name)) {
        const children: Node[] = [];
        node.forEach(child => children.push(child));
        return paragraphs(children);
      }
      return [
        state.schema.nodes.paragraph!.create(
          { blockId: node.attrs.blockId, textAlign: node.attrs.textAlign ?? null },
          node.content,
        ),
      ];
    });
  const makeList = (nodes: Node[]): Node => {
    const itemType = type === 'taskList' ? 'taskItem' : 'listItem';
    const items = nodes
      .flatMap(node => {
        if (lists.has(node.type.name)) {
          const children: Node[] = [];
          node.forEach(child => children.push(child));
          return children;
        }
        return [node];
      })
      .flatMap(node => {
        if (['listItem', 'taskItem'].includes(node.type.name)) {
          return [
            state.schema.nodes[itemType]!.create(
              {
                blockId: node.attrs.blockId,
                ...(itemType === 'taskItem' ? { checked: node.attrs.checked ?? false } : {}),
              },
              node.content,
            ),
          ];
        }
        return paragraphs([node]).map(paragraph =>
          state.schema.nodes[itemType]!.create(
            { blockId: generateId(), ...(itemType === 'taskItem' ? { checked: false } : {}) },
            paragraph,
          ),
        );
      });
    const onlyList = nodes.length === 1 && lists.has(nodes[0]!.type.name) ? nodes[0]! : null;
    return state.schema.nodes[type]!.create(
      {
        blockId: onlyList?.attrs.blockId ?? generateId(),
        ...(type === 'orderedList' ? { start: onlyList?.attrs.start ?? 1 } : {}),
      },
      items,
    );
  };
  let converted: Node[];
  if (lists.has(type)) converted = [makeList(selected)];
  else {
    converted = paragraphs(selected);
    if (type === 'heading')
      converted = converted.map(node =>
        state.schema.nodes.heading!.create(
          { blockId: node.attrs.blockId, textAlign: node.attrs.textAlign ?? null, level },
          node.content,
        ),
      );
    if (type === 'blockquote')
      converted = [
        state.schema.nodes.blockquote!.create(
          {
            blockId:
              selected.length === 1 && selected[0]!.type.name === 'blockquote'
                ? selected[0]!.attrs.blockId
                : generateId(),
          },
          converted,
        ),
      ];
  }
  let from = range.from;
  let to = range.to;
  let content = Fragment.fromArray(converted);
  let offset = 0;
  const parent = range.$from.parent;
  // Lift a subset of list items, retaining a list on either side of the selection.
  if (lists.has(parent.type.name)) {
    const before = parent.content.cut(0, range.$from.parentOffset);
    const after = parent.content.cut(range.$to.parentOffset);
    from = range.$from.before();
    to = range.$from.after();
    const prefix = before.size ? parent.copy(before) : null;
    const suffix = after.size
      ? parent.type.create(
          {
            ...parent.attrs,
            blockId: prefix ? generateId() : parent.attrs.blockId,
            ...(parent.type.name === 'orderedList' ? { start: Number(parent.attrs.start) + range.$to.index() } : {}),
          },
          after,
        )
      : null;
    offset = prefix?.nodeSize ?? 0;
    content = Fragment.fromArray([...(prefix ? [prefix] : []), ...converted, ...(suffix ? [suffix] : [])]);
  }
  const $from = state.doc.resolve(from),
    $to = state.doc.resolve(to);
  if (!$from.sameParent($to) || !$from.parent.canReplace($from.index(), $to.index(), content)) return null;
  const tr = state.tr.replaceWith(from, to, content);
  const start = from + offset;
  const end = start + Fragment.fromArray(converted).size;
  tr.setSelection(NodeRangeSelection.create(tr.doc, start, end, tr.doc.resolve(start).depth));
  return tr;
}

export function duplicateBlockRange(state: EditorState): Transaction | null {
  const range = selectedBlockRange(state);
  if (!range) return null;
  const nodes: Node[] = [];
  state.doc
    .slice(range.from, range.to)
    .content.forEach(node => nodes.push(state.schema.nodeFromJSON(duplicateBlockWithFreshIds(node.toJSON()))));
  const content = Fragment.fromArray(nodes);
  if (!range.$to.parent.canReplace(range.$to.index(), range.$to.index(), content)) return null;
  const tr = state.tr.insert(range.to, content);
  tr.setSelection(NodeRangeSelection.create(tr.doc, range.to, range.to + content.size, range.$to.depth));
  return tr;
}
