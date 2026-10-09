import type { ContentOperation, EditorBlock, EditorDocument } from '@dontskb/editor';
import type { AgentSelectionRange } from '../domain/agent-state';
import { AgentToolFailure } from './agent-tool-failure';

function invalid(reason: string): never {
  throw new AgentToolFailure('invalid_arguments', { reason });
}
function blocks(content: EditorDocument) {
  const result = new Map<string, EditorBlock>();
  const visit = (node: EditorBlock) => {
    if (typeof node.attrs?.blockId === 'string') result.set(node.attrs.blockId, node);
    for (const child of node.content ?? []) visit(child);
  };
  visit(content);
  return result;
}
function surrogateBoundary(text: string, offset: number) {
  return (
    offset > 0 &&
    offset < text.length &&
    /[\uD800-\uDBFF]/.test(text[offset - 1]!) &&
    /[\uDC00-\uDFFF]/.test(text[offset]!)
  );
}
/** Validate stable targets and text offsets against one authoritative snapshot. */
export function validateAgentSelection(content: EditorDocument, ranges: readonly AgentSelectionRange[]) {
  if (ranges.length === 0 || ranges.length > 20) invalid('selection_range_count');
  const indexed = blocks(content);
  const order = [...indexed.keys()];
  const seen = new Set<string>();
  let previous = -1;
  for (const range of ranges) {
    const block = indexed.get(range.blockId);
    if (!block || !['paragraph', 'heading'].includes(block.type)) invalid('unsupported_selection_block');
    if ((block.content ?? []).some(node => node.type !== 'text')) invalid('unsupported_selection_inline');
    const position = order.indexOf(range.blockId);
    if (seen.has(range.blockId) || position <= previous) invalid('selection_order_or_overlap');
    previous = position;
    seen.add(range.blockId);
    const text = (block.content ?? []).map(node => node.text ?? '').join('');
    if (
      !Number.isInteger(range.from) ||
      !Number.isInteger(range.to) ||
      range.from < 0 ||
      range.to < range.from ||
      range.to > text.length
    )
      invalid('selection_range_bounds');
    if (surrogateBoundary(text, range.from) || surrogateBoundary(text, range.to))
      invalid('selection_surrogate_boundary');
    if (text.slice(range.from, range.to) !== range.selectedText) invalid('selection_text_mismatch');
  }
}
/** Replaces only application-bound text, retaining every outside node, mark and block attribute. */
export function replaceAgentSelection(
  content: EditorDocument,
  ranges: readonly AgentSelectionRange[],
  replacements: readonly { blockId: string; text: string }[],
): { operations: ContentOperation[]; selectionRanges: AgentSelectionRange[] } {
  validateAgentSelection(content, ranges);
  if (
    replacements.length !== ranges.length ||
    new Set(replacements.map(item => item.blockId)).size !== ranges.length ||
    replacements.some(item => !ranges.some(range => range.blockId === item.blockId))
  )
    invalid('selection_replacement_targets');
  if (
    replacements.every(
      replacement => ranges.find(range => range.blockId === replacement.blockId)?.selectedText === replacement.text,
    )
  )
    invalid('empty_change');
  const indexed = blocks(content);
  const operations: ContentOperation[] = [];
  const selectionRanges: AgentSelectionRange[] = [];
  for (const range of ranges) {
    const block = indexed.get(range.blockId)!;
    const replacement = replacements.find(item => item.blockId === range.blockId)!;
    if (
      replacement.text.length > 60_000 ||
      /[\r\n]/.test(replacement.text) ||
      /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(replacement.text)
    )
      invalid('selection_replacement_must_be_inline_text');
    const before: EditorBlock[] = [];
    const after: EditorBlock[] = [];
    let offset = 0;
    let insertionNode: EditorBlock | undefined;
    for (const node of block.content ?? []) {
      const text = node.text ?? '';
      const end = offset + text.length;
      if (!insertionNode && offset <= range.from && end > range.from) insertionNode = node;
      const beforeEnd = Math.min(text.length, Math.max(0, range.from - offset));
      if (beforeEnd > 0) before.push({ ...structuredClone(node), text: text.slice(0, beforeEnd) });
      const afterStart = Math.min(text.length, Math.max(0, range.to - offset));
      if (afterStart < text.length) after.push({ ...structuredClone(node), text: text.slice(afterStart) });
      offset = end;
    }
    // A zero-length refined selection (a prior deletion) uses adjacent marks without widening it.
    insertionNode ??= (block.content ?? []).at(-1);
    const middle = replacement.text
      ? [
          {
            type: 'text',
            text: replacement.text,
            ...(insertionNode?.marks ? { marks: structuredClone(insertionNode.marks) } : {}),
          },
        ]
      : [];
    operations.push({ type: 'replaceBlockContent', blockId: range.blockId, content: [...before, ...middle, ...after] });
    selectionRanges.push({ ...range, to: range.from + replacement.text.length, selectedText: replacement.text });
  }
  return { operations, selectionRanges };
}
