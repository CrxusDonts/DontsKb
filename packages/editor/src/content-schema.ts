import { getSchema } from '@tiptap/core';
import { z } from 'zod';

import { BLOCK_ID_NODE_TYPES } from './tiptap/block-id';
import { parseAssetBlockAttributes } from './tiptap/asset-block';
import { createEditorExtensions } from './tiptap/create-editor-extensions';
import { parseInternalLinkAttributes } from './tiptap/internal-link';

export type EditorBlock = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: EditorBlock[];
  text?: string;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
};

export type EditorDocument = EditorBlock & { type: 'doc' };

const editorSchema = getSchema(createEditorExtensions());
const addressableNodeTypes = new Set<string>(BLOCK_ID_NODE_TYPES);

const attributesSchema = z.record(z.string(), z.unknown());

const editorMarkSchema = z.object({
  type: z.string(),
  attrs: attributesSchema.optional(),
}).strict();

const editorBlockSchema: z.ZodTypeAny = z.lazy((): z.ZodTypeAny => z.object({
  type: z.string(),
  attrs: attributesSchema.optional(),
  content: z.array(editorBlockSchema).optional(),
  text: z.string().optional(),
  marks: z.array(editorMarkSchema).optional(),
}).strict());

function validationError(message: string): Error {
  return new Error(`Invalid editor document: ${message}`);
}

function validateNodeTypes(node: EditorBlock, path: string): void {
  const nodeType = editorSchema.nodes[node.type];
  if (nodeType === undefined) {
    throw validationError(`unknown node type "${node.type}" at ${path}`);
  }

  for (const attributeName of Object.keys(node.attrs ?? {})) {
    if (!(attributeName in (nodeType.spec.attrs ?? {}))) {
      throw validationError(`unknown attribute "${attributeName}" at ${path}`);
    }
  }

  if (node.type === 'internalLink') {
    try {
      parseInternalLinkAttributes(node.attrs);
    } catch (error) {
      throw validationError(error instanceof Error ? error.message : `invalid attributes at ${path}`);
    }
  }

  if (node.type === 'assetImage' || node.type === 'attachment') {
    try {
      parseAssetBlockAttributes(node.attrs);
    } catch (error) {
      throw validationError(error instanceof Error ? error.message : `invalid attributes at ${path}`);
    }
  }

  for (const [index, mark] of (node.marks ?? []).entries()) {
    const markType = editorSchema.marks[mark.type];
    if (markType === undefined) {
      throw validationError(`unknown mark type "${mark.type}" at ${path}.marks[${index}]`);
    }
    for (const attributeName of Object.keys(mark.attrs ?? {})) {
      if (!(attributeName in (markType.spec.attrs ?? {}))) {
        throw validationError(`unknown mark attribute "${attributeName}" at ${path}.marks[${index}]`);
      }
    }
  }

  for (const [index, child] of (node.content ?? []).entries()) {
    validateNodeTypes(child, `${path}.content[${index}]`);
  }
}

function validateAddressableBlocks(document: EditorDocument): void {
  const blockIds = new Set<string>();

  function visit(node: EditorBlock, path: string): void {
    if (addressableNodeTypes.has(node.type)) {
      const blockId = node.attrs?.blockId;
      if (typeof blockId !== 'string' || blockId.trim().length === 0) {
        throw validationError(`addressable block at ${path} requires a non-empty blockId`);
      }
      if (blockIds.has(blockId)) {
        throw validationError(`duplicate blockId "${blockId}" at ${path}`);
      }
      blockIds.add(blockId);
    }

    for (const [index, child] of (node.content ?? []).entries()) {
      visit(child, `${path}.content[${index}]`);
    }
  }

  visit(document, 'document');
}

export function createEmptyDocument(blockId: string): EditorDocument {
  return parseEditorDocument({
    type: 'doc',
    content: [{ type: 'paragraph', attrs: { blockId } }],
  });
}

export function parseEditorDocument(value: unknown): EditorDocument {
  const result = editorBlockSchema.safeParse(value);
  if (!result.success) {
    throw validationError(result.error.message);
  }
  const document = result.data as unknown as EditorDocument;
  if (document.type !== 'doc') {
    throw validationError('root node must have type "doc"');
  }

  validateNodeTypes(document, 'document');
  validateAddressableBlocks(document);
  try {
    editorSchema.nodeFromJSON(document).check();
  } catch (error) {
    throw validationError(error instanceof Error ? error.message : 'content does not match the editor schema');
  }
  return document;
}

export function extractPlainText(document: EditorDocument): string {
  const textOf = (node: EditorBlock): string => {
    if (node.type === 'text') {
      return node.text ?? '';
    }
    if (node.type === 'assetImage') {
      const alt = node.attrs?.alt;
      return typeof alt === 'string' && alt.length > 0 ? alt : String(node.attrs?.filename ?? '');
    }
    if (node.type === 'attachment') {
      return String(node.attrs?.filename ?? '');
    }
    return (node.content ?? []).map(textOf).join('');
  };

  return (document.content ?? []).map(textOf).join('\n');
}
