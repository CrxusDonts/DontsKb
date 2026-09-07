import { parseDiagramAttributes } from './tiptap/diagram';
import { validateColumns } from './tiptap/columns';
import { validateColorMark } from './tiptap/text-color';
import { getSchema } from '@tiptap/core';
import type { Schema } from '@tiptap/pm/model';
import { z } from 'zod';

import type { EditorBlock, EditorDocument } from './content-schema';
import { parseAssetBlockAttributes, assetBlockAttributesSchema } from './tiptap/asset-block';
import { BLOCK_ID_NODE_TYPES } from './tiptap/block-id';
import { validateTableAttributes, validateTableGeometry } from './tiptap/table';
import { parseCalloutAttributes } from './tiptap/callout';
import { createEditorExtensions } from './tiptap/create-editor-extensions';
import { parseInternalLinkAttributes } from './tiptap/internal-link';

export type ContentSchemaVersion = 1 | 2 | 3 | 4 | 5 | 6;
export const CURRENT_CONTENT_SCHEMA_VERSION: ContentSchemaVersion = 6;

const schemas: Record<ContentSchemaVersion, Schema> = {
  1: getSchema(createEditorExtensions({ contentSchemaVersion: 1 })),
  2: getSchema(createEditorExtensions({ contentSchemaVersion: 2 })),
  3: getSchema(createEditorExtensions({ contentSchemaVersion: 3 })),
  4: getSchema(createEditorExtensions({ contentSchemaVersion: 4 })),
  5: getSchema(createEditorExtensions({ contentSchemaVersion: 5 })),
  6: getSchema(createEditorExtensions({ contentSchemaVersion: 6 })),
};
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

export function requireSupportedContentSchemaVersion(version: number): ContentSchemaVersion {
  if (version !== 1 && version !== 2 && version !== 3 && version !== 4 && version !== 5 && version !== 6) {
    throw new Error(`Unsupported editor content schema version: ${version}.`);
  }
  return version;
}

function validateNodeTypes(node: EditorBlock, path: string, schema: Schema): void {
  const nodeType = schema.nodes[node.type];
  if (nodeType === undefined) {
    throw validationError(`unknown node type "${node.type}" at ${path}`);
  }

  for (const attributeName of Object.keys(node.attrs ?? {})) {
    if (!(attributeName in (nodeType.spec.attrs ?? {}))) {
      throw validationError(`unknown attribute "${attributeName}" at ${path}`);
    }
  }

  try {
    validateTableAttributes(node);
    if (node.attrs?.textAlign != null && (typeof node.attrs.textAlign !== 'string' || !['left', 'center', 'right'].includes(node.attrs.textAlign))) throw new Error('Invalid text alignment.');
    if (node.type === 'internalLink') parseInternalLinkAttributes(node.attrs);
    if (node.type === 'assetImage') parseAssetBlockAttributes(node.attrs);
    if (node.type === 'attachment') assetBlockAttributesSchema.parse(node.attrs);
    if (node.type === 'diagram') parseDiagramAttributes(node.attrs);
    if (node.type === 'callout') parseCalloutAttributes(node.attrs);
  } catch (error) {
    throw validationError(error instanceof Error ? error.message : `invalid attributes at ${path}`);
  }

  for (const [index, mark] of (node.marks ?? []).entries()) {
    try { validateColorMark(mark.type, mark.attrs); } catch (error) {
      throw validationError(error instanceof Error ? error.message : `invalid color at ${path}`);
    }
    const markType = schema.marks[mark.type];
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
    validateNodeTypes(child, `${path}.content[${index}]`, schema);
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

export function parseVersionedDocument(input: unknown, version: number): EditorDocument {
  const supportedVersion = requireSupportedContentSchemaVersion(version);
  const result = editorBlockSchema.safeParse(input);
  if (!result.success) throw validationError(result.error.message);
  const document = result.data as unknown as EditorDocument;
  if (document.type !== 'doc') throw validationError('root node must have type "doc"');

  const schema = schemas[supportedVersion];
  validateNodeTypes(document, 'document', schema);
  validateAddressableBlocks(document);
  if (!validateColumns(document)) throw validationError('Invalid column layout.');
  try {
    const parsed = schema.nodeFromJSON(document);
    parsed.check();
    parsed.descendants(node => { if (node.type.name === 'table') validateTableGeometry(node); });
  } catch (error) {
    throw validationError(error instanceof Error ? error.message : 'content does not match the editor schema');
  }
  return document;
}

export function migrateEditorDocument(input: unknown, fromVersion: number): {
  content: EditorDocument;
  contentSchemaVersion: 6;
} {
  const content = parseVersionedDocument(input, fromVersion);
  return {
    content: parseVersionedDocument(content, CURRENT_CONTENT_SCHEMA_VERSION),
    contentSchemaVersion: 6 as const,
  };
}
