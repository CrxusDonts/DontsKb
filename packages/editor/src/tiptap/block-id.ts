import type { EditorBlock, EditorDocument } from '../content-schema';

export const BLOCK_ID_NODE_TYPES = [
  'htmlEmbed',
  'diagram',
  'columns',
  'column',
  'details',
  'detailsSummary',
  'detailsContent',
  'paragraph',
  'heading',
  'bulletList',
  'orderedList',
  'taskList',
  'listItem',
  'taskItem',
  'blockquote',
  'codeBlock',
  'horizontalRule',
  'assetImage',
  'attachment',
  'callout',
  'table',
  'tableRow',
  'tableCell',
  'tableHeader',
] as const;

const blockIdNodeTypes = new Set<string>(BLOCK_ID_NODE_TYPES);

export function createBlockId(): string {
  return globalThis.crypto.randomUUID();
}

function hasBlockId(node: EditorBlock): boolean {
  const blockId = node.attrs?.blockId;
  return typeof blockId === 'string' && blockId.trim().length > 0;
}

function repairNode(node: EditorBlock, createId: () => string): [EditorBlock, boolean] {
  const needsId = blockIdNodeTypes.has(node.type) && !hasBlockId(node);
  const repairedAttrs = needsId ? { ...node.attrs, blockId: createId() } : node.attrs;
  let changed = needsId;
  let content = node.content;

  if (content !== undefined) {
    const repairedChildren = content.map(child => {
      const [repaired, childChanged] = repairNode(child, createId);
      changed ||= childChanged;
      return repaired;
    });
    if (changed) {
      content = repairedChildren;
    }
  }

  if (!changed) {
    return [node, false];
  }

  return [
    {
      ...node,
      ...(content === undefined ? {} : { content }),
      ...(repairedAttrs === undefined ? {} : { attrs: repairedAttrs }),
    },
    true,
  ];
}

export function repairMissingBlockIds(
  document: EditorDocument,
  createId: () => string = createBlockId,
): EditorDocument {
  const [repaired] = repairNode(document, createId);
  return repaired as EditorDocument;
}

export function duplicateBlockWithFreshIds(block: EditorBlock, createId: () => string = createBlockId): EditorBlock {
  return {
    ...block,
    ...(block.attrs === undefined ? {} : { attrs: { ...block.attrs } }),
    ...(blockIdNodeTypes.has(block.type) ? { attrs: { ...block.attrs, blockId: createId() } } : {}),
    ...(block.content === undefined
      ? {}
      : { content: block.content.map(child => duplicateBlockWithFreshIds(child, createId)) }),
    ...(block.marks === undefined
      ? {}
      : {
          marks: block.marks.map(mark => ({
            ...mark,
            ...(mark.attrs === undefined ? {} : { attrs: { ...mark.attrs } }),
          })),
        }),
  };
}
