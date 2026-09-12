import { buildImageReplacement, buildDiagramReplacement } from './media-operations';
import { ContentValidationError, type ContentValidationIssue } from './content-validation';
import { contentNodeShapeSchema } from './content-shape';
import { z } from 'zod';

import { parseEditorDocument, type EditorBlock, type EditorDocument } from './content-schema';
import { BLOCK_ID_NODE_TYPES } from './tiptap/block-id';

const identifier = z.string().refine(value => value.trim().length > 0, 'Block ID must not be blank');
const attributes = z.record(z.string(), z.unknown());
const destination = { parentBlockId: identifier.nullable(), beforeBlockId: identifier.nullable() };

export const contentOperationSchema = z.discriminatedUnion('type', [
  z
    .object({ type: z.literal('insertBlocks'), ...destination, blocks: z.array(contentNodeShapeSchema).min(1) })
    .strict(),
  z
    .object({ type: z.literal('replaceBlockContent'), blockId: identifier, content: z.array(contentNodeShapeSchema) })
    .strict(),
  z.object({ type: z.literal('updateBlockAttributes'), blockId: identifier, attributes }).strict(),
  z.object({ type: z.literal('moveBlocks'), blockIds: z.array(identifier).min(1), ...destination }).strict(),
  z.object({ type: z.literal('deleteBlocks'), blockIds: z.array(identifier).min(1) }).strict(),
  z.object({ type: z.literal('replaceImage'), blockId: identifier, assetId: z.uuid() }).strict(),
  z
    .object({
      type: z.literal('replaceDiagram'),
      blockId: identifier,
      sourceAssetId: z.uuid(),
      previewAssetId: z.uuid(),
    })
    .strict(),
]);
export const contentOperationsSchema = z.array(contentOperationSchema).max(100);
export type ContentOperation = z.infer<typeof contentOperationSchema>;
export type ContentOperationErrorCode =
  | 'invalid_operation'
  | 'block_not_found'
  | 'duplicate_block_id'
  | 'overlapping_selection'
  | 'invalid_destination'
  | 'block_id_immutable'
  | 'invalid_content';

export class ContentOperationError extends Error {
  constructor(
    readonly code: ContentOperationErrorCode,
    readonly operationIndex: number,
    readonly blockId?: string,
    readonly issues?: readonly ContentValidationIssue[],
  ) {
    super(`Content operation ${operationIndex}: ${code}`);
    this.name = 'ContentOperationError';
  }
}

type Entry = { node: EditorBlock; parent: EditorBlock; ancestors: EditorBlock[] };
const addressableTypes = new Set<string>(BLOCK_ID_NODE_TYPES);

function indexBlocks(document: EditorDocument, operationIndex: number): Map<string, Entry> {
  const index = new Map<string, Entry>();
  function visit(parent: EditorBlock, ancestors: EditorBlock[]): void {
    for (const node of parent.content ?? []) {
      if (addressableTypes.has(node.type)) {
        const id = node.attrs?.blockId;
        if (typeof id !== 'string' || id.trim().length === 0)
          throw new ContentOperationError('invalid_content', operationIndex);
        if (index.has(id)) throw new ContentOperationError('duplicate_block_id', operationIndex, id);
        index.set(id, { node, parent, ancestors });
      }
      visit(node, [...ancestors, node]);
    }
  }
  visit(document, []);
  return index;
}

/** Apply a sequential batch on a copy; only the final tree must match the content schema. */
export function applyContentOperations(
  content: EditorDocument,
  operations: readonly ContentOperation[],
  context: { assets?: ReadonlyMap<string, { id: string; filename: string; mimeType: string; size: number }> } = {},
): {
  content: EditorDocument;
  changedBlockIds: string[];
} {
  const parsedOperations = contentOperationsSchema.safeParse(operations);
  if (!parsedOperations.success) {
    const index = parsedOperations.error.issues[0]?.path[0];
    throw new ContentOperationError('invalid_operation', typeof index === 'number' ? index : -1);
  }
  let document: EditorDocument;
  try {
    document = structuredClone(parseEditorDocument(content));
  } catch (error) {
    throw new ContentOperationError(
      'invalid_content',
      -1,
      undefined,
      error instanceof ContentValidationError ? error.issues : undefined,
    );
  }
  const changes = new Set<string>();
  const mark = (node: EditorBlock): void => {
    const id = node.attrs?.blockId;
    if (typeof id === 'string') changes.add(id);
  };
  const markSubtree = (node: EditorBlock): void => {
    mark(node);
    for (const child of node.content ?? []) markSubtree(child);
  };

  for (const [operationIndex, operation] of parsedOperations.data.entries()) {
    const clone = <T>(value: T): T => {
      try {
        return structuredClone(value);
      } catch {
        throw new ContentOperationError('invalid_content', operationIndex);
      }
    };
    const index = indexBlocks(document, operationIndex);
    const find = (id: string): Entry => {
      const entry = index.get(id);
      if (!entry) throw new ContentOperationError('block_not_found', operationIndex, id);
      return entry;
    };
    const locateDestination = (parentId: string | null, beforeId: string | null) => {
      const parent = parentId === null ? document : find(parentId).node;
      const before = beforeId === null ? undefined : find(beforeId);
      if (before && before.parent !== parent)
        throw new ContentOperationError('invalid_destination', operationIndex, beforeId ?? undefined);
      return { parent, before: before?.node };
    };
    const insert = (parent: EditorBlock, before: EditorBlock | undefined, blocks: EditorBlock[]): void => {
      parent.content ??= [];
      parent.content.splice(before ? parent.content.indexOf(before) : parent.content.length, 0, ...blocks);
      for (const block of blocks) markSubtree(block);
      mark(parent);
    };
    const select = (ids: string[]): Entry[] => {
      const entries = ids.map(find);
      const nodes = new Set(entries.map(entry => entry.node));
      if (nodes.size !== entries.length) throw new ContentOperationError('overlapping_selection', operationIndex);
      for (const entry of entries) {
        if (entry.ancestors.some(ancestor => nodes.has(ancestor))) {
          throw new ContentOperationError('overlapping_selection', operationIndex, String(entry.node.attrs?.blockId));
        }
      }
      return entries;
    };
    const remove = (entries: Entry[]): void => {
      for (const { node, parent } of entries) {
        const children = parent.content!;
        children.splice(children.indexOf(node), 1);
        markSubtree(node);
        mark(parent);
      }
    };

    switch (operation.type) {
      case 'insertBlocks': {
        const { parent, before } = locateDestination(operation.parentBlockId, operation.beforeBlockId);
        insert(parent, before, clone(operation.blocks));
        break;
      }
      case 'replaceBlockContent': {
        const { node } = find(operation.blockId);
        markSubtree(node);
        node.content = clone(operation.content);
        markSubtree(node);
        break;
      }
      case 'updateBlockAttributes': {
        const { node } = find(operation.blockId);
        if (Object.hasOwn(operation.attributes, 'blockId'))
          throw new ContentOperationError('block_id_immutable', operationIndex, operation.blockId);
        node.attrs = { ...node.attrs, ...clone(operation.attributes) };
        mark(node);
        break;
      }
      case 'replaceImage':
      case 'replaceDiagram': {
        const { node } = find(operation.blockId);
        const asset = (id: string) => {
          const resolved = context.assets?.get(id);
          if (!resolved) throw new ContentOperationError('invalid_content', operationIndex, operation.blockId);
          return resolved;
        };
        try {
          const patch =
            operation.type === 'replaceImage'
              ? buildImageReplacement(node, asset(operation.assetId))
              : buildDiagramReplacement(node, asset(operation.sourceAssetId), asset(operation.previewAssetId));
          if (patch.type !== 'updateBlockAttributes') throw new Error('Invalid media operation.');
          node.attrs = { ...node.attrs, ...patch.attributes };
        } catch (error) {
          if (error instanceof ContentOperationError) throw error;
          throw new ContentOperationError('invalid_content', operationIndex, operation.blockId);
        }
        mark(node);
        break;
      }
      case 'moveBlocks': {
        const entries = select(operation.blockIds);
        const { parent, before } = locateDestination(operation.parentBlockId, operation.beforeBlockId);
        const parentAncestors = operation.parentBlockId === null ? [] : find(operation.parentBlockId).ancestors;
        if (entries.some(({ node }) => node === parent || parentAncestors.includes(node) || node === before)) {
          throw new ContentOperationError(
            'invalid_destination',
            operationIndex,
            operation.parentBlockId ?? operation.beforeBlockId ?? undefined,
          );
        }
        remove(entries);
        insert(
          parent,
          before,
          entries.map(entry => entry.node),
        );
        break;
      }
      case 'deleteBlocks':
        remove(select(operation.blockIds));
        break;
    }
    // Keep IDs unambiguous for every subsequent operation, including newly inserted descendants.
    indexBlocks(document, operationIndex);
  }
  try {
    document = parseEditorDocument(document);
  } catch (error) {
    throw new ContentOperationError(
      'invalid_content',
      operations.length - 1,
      undefined,
      error instanceof ContentValidationError ? error.issues : undefined,
    );
  }
  return { content: document, changedBlockIds: [...changes] };
}
