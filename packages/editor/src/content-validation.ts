import { getSchema } from '@tiptap/core';
import type { Schema, Node as ProseMirrorNode } from '@tiptap/pm/model';
import { z } from 'zod';
import type { EditorBlock, EditorDocument } from './content-schema';
import { contentNodeShapeSchema } from './content-shape';
import { getContentTypeDefinition } from './content-definitions';
import { createContentExtensions } from './tiptap/create-content-extensions';
import { BLOCK_ID_NODE_TYPES } from './tiptap/block-id';
import { validateColumns } from './tiptap/columns';
import { validateTableGeometry } from './tiptap/table';
import { validateColorMark } from './tiptap/text-color';
import {
  CURRENT_CONTENT_SCHEMA_VERSION,
  requireSupportedContentSchemaVersion,
  type ContentSchemaVersion,
} from './content-schema-version';

export type ContentValidationCode =
  | 'unsupported_version'
  | 'invalid_shape'
  | 'unknown_node'
  | 'unknown_attribute'
  | 'invalid_attributes'
  | 'unknown_mark'
  | 'invalid_mark'
  | 'missing_block_id'
  | 'duplicate_block_id'
  | 'invalid_structure';
export interface ContentValidationIssue {
  code: ContentValidationCode;
  path: (string | number)[];
  blockId?: string;
  message: string;
}
export class ContentValidationError extends Error {
  constructor(readonly issues: readonly ContentValidationIssue[]) {
    super(`Invalid editor document: ${issues[0]?.message ?? 'invalid content'}`);
    this.name = 'ContentValidationError';
  }
}
const schemas = new Map<ContentSchemaVersion, Schema>();
const addressable = new Set<string>(BLOCK_ID_NODE_TYPES);
function schemaFor(version: number): Schema {
  const supported = requireSupportedContentSchemaVersion(version);
  let schema = schemas.get(supported);
  if (!schema) {
    schema = getSchema(createContentExtensions({ contentSchemaVersion: supported }));
    schemas.set(supported, schema);
  }
  return schema;
}
function issue(
  code: ContentValidationCode,
  path: (string | number)[],
  message: string,
  node?: EditorBlock,
): ContentValidationIssue {
  const blockId = node?.attrs?.blockId;
  return { code, path, message, ...(typeof blockId === 'string' ? { blockId } : {}) };
}
function errorIssues(
  error: unknown,
  code: ContentValidationCode,
  path: (string | number)[],
  node?: EditorBlock,
): ContentValidationIssue[] {
  if (error instanceof z.ZodError)
    return error.issues.map(item =>
      issue(
        code,
        [...path, ...item.path.map(key => (typeof key === 'number' ? key : String(key)))],
        item.message,
        node,
      ),
    );
  return [issue(code, path, error instanceof Error ? error.message : 'Invalid content.', node)];
}
function attributesOf(node: EditorBlock, schema: Schema, path: (string | number)[]): ContentValidationIssue[] {
  const type = schema.nodes[node.type];
  if (!type) return [issue('unknown_node', [...path, 'type'], `unknown node type "${node.type}"`, node)];
  const issues: ContentValidationIssue[] = [];
  for (const name of Object.keys(node.attrs ?? {})) {
    if (!(name in (type.spec.attrs ?? {})))
      issues.push(issue('unknown_attribute', [...path, 'attrs', name], `unknown attribute "${name}"`, node));
  }
  if (
    addressable.has(node.type) &&
    (typeof node.attrs?.blockId !== 'string' || node.attrs.blockId.trim().length === 0)
  ) {
    issues.push(
      issue('missing_block_id', [...path, 'attrs', 'blockId'], 'addressable block requires a non-empty blockId', node),
    );
  }
  if (
    node.attrs?.textAlign != null &&
    (typeof node.attrs.textAlign !== 'string' || !['left', 'center', 'right'].includes(node.attrs.textAlign))
  ) {
    issues.push(issue('invalid_attributes', [...path, 'attrs', 'textAlign'], 'Invalid text alignment.', node));
  }
  try {
    getContentTypeDefinition(node.type)?.validateAttributes?.(node);
  } catch (error) {
    issues.push(...errorIssues(error, 'invalid_attributes', [...path, 'attrs'], node));
  }
  return issues;
}

/** Checks complete attributes, not a partial patch; combine a patch with current attributes first. */
export function validateContentAttributes(
  type: string,
  attrs: unknown,
  version: number = CURRENT_CONTENT_SCHEMA_VERSION,
): ContentValidationIssue[] {
  let schema: Schema;
  try {
    schema = schemaFor(version);
  } catch (error) {
    return errorIssues(error, 'unsupported_version', []);
  }
  const parsed = z.record(z.string(), z.unknown()).safeParse(attrs);
  if (!parsed.success) return errorIssues(parsed.error, 'invalid_shape', ['attrs']);
  return attributesOf({ type, attrs: parsed.data }, schema, []);
}

function validateTree(input: unknown, version: number, document: boolean): ContentValidationIssue[] {
  let schema: Schema;
  try {
    schema = schemaFor(version);
  } catch (error) {
    return errorIssues(error, 'unsupported_version', []);
  }
  let parsed: ReturnType<typeof contentNodeShapeSchema.safeParse>;
  try {
    parsed = contentNodeShapeSchema.safeParse(input);
  } catch (error) {
    return errorIssues(error, 'invalid_shape', []);
  }
  if (!parsed.success) return errorIssues(parsed.error, 'invalid_shape', []);
  const root = parsed.data;
  if (document && root.type !== 'doc')
    return [issue('invalid_structure', ['type'], 'root node must have type "doc"', root)];
  const issues: ContentValidationIssue[] = [];
  const ids = new Set<string>();
  function visit(node: EditorBlock, path: (string | number)[], inheritedId?: string): void {
    const blockId = typeof node.attrs?.blockId === 'string' ? node.attrs.blockId : inheritedId;
    const context = blockId ? { ...node, attrs: { ...node.attrs, blockId } } : node;
    issues.push(...attributesOf(node, schema, path));
    if (addressable.has(node.type) && typeof node.attrs?.blockId === 'string') {
      if (ids.has(node.attrs.blockId))
        issues.push(
          issue('duplicate_block_id', [...path, 'attrs', 'blockId'], `duplicate blockId "${node.attrs.blockId}"`, node),
        );
      ids.add(node.attrs.blockId);
    }
    for (const [index, mark] of (node.marks ?? []).entries()) {
      const markPath = [...path, 'marks', index];
      const markType = schema.marks[mark.type];
      if (!markType)
        issues.push(issue('unknown_mark', [...markPath, 'type'], `unknown mark type "${mark.type}"`, context));
      else
        for (const name of Object.keys(mark.attrs ?? {})) {
          if (!(name in (markType.spec.attrs ?? {})))
            issues.push(
              issue('unknown_attribute', [...markPath, 'attrs', name], `unknown mark attribute "${name}"`, context),
            );
        }
      try {
        validateColorMark(mark.type, mark.attrs);
      } catch (error) {
        issues.push(...errorIssues(error, 'invalid_mark', [...markPath, 'attrs'], context));
      }
    }
    for (const [index, child] of (node.content ?? []).entries()) visit(child, [...path, 'content', index], blockId);
  }
  visit(root, []);
  if (issues.length) return issues;
  // A standalone column has an unknown outside parent; complete documents must enforce placement.
  if (!validateColumns(root, !document && root.type === 'column'))
    issues.push(issue('invalid_structure', [], 'Invalid column layout.', root));
  function structure(parsedNode: ProseMirrorNode, node: EditorBlock, path: (string | number)[]): void {
    try {
      if (!parsedNode.type.validContent(parsedNode.content)) throw new Error(`Invalid content for node ${node.type}`);
      if (node.type === 'table') validateTableGeometry(parsedNode);
    } catch (error) {
      issues.push(...errorIssues(error, 'invalid_structure', path, node));
    }
    parsedNode.forEach((child, _offset, index) => {
      const inputChild = node.content?.[index];
      if (inputChild) structure(child, inputChild, [...path, 'content', index]);
    });
  }
  let parsedRoot: ProseMirrorNode;
  try {
    parsedRoot = schema.nodeFromJSON(root);
  } catch (error) {
    return [...issues, ...errorIssues(error, 'invalid_structure', [], root)];
  }
  structure(parsedRoot, root, []);
  // PM also enforces mark sets and mark attribute rules beyond parent content matching.
  if (!issues.length) {
    try {
      parsedRoot.check();
    } catch (error) {
      issues.push(...errorIssues(error, 'invalid_structure', [], root));
    }
  }
  return issues;
}
export function validateContentNode(
  input: unknown,
  version: number = CURRENT_CONTENT_SCHEMA_VERSION,
): ContentValidationIssue[] {
  return validateTree(input, version, false);
}
export function validateDocumentContent(
  input: unknown,
  version: number = CURRENT_CONTENT_SCHEMA_VERSION,
): ContentValidationIssue[] {
  return validateTree(input, version, true);
}
export function parseValidatedDocument(input: unknown, version: number): EditorDocument {
  // Keep unsupported-version exceptions distinguishable for future-version recovery.
  requireSupportedContentSchemaVersion(version);
  const issues = validateDocumentContent(input, version);
  if (issues.length) throw new ContentValidationError(issues);
  return contentNodeShapeSchema.parse(input) as EditorDocument;
}

export function getContentCapabilities(version: number = CURRENT_CONTENT_SCHEMA_VERSION) {
  const schema = schemaFor(version);
  return {
    contentSchemaVersion: version,
    nodes: Object.entries(schema.nodes).map(([type, node]) => {
      const definition = getContentTypeDefinition(type);
      return {
        type,
        addressable: addressable.has(type),
        searchable: definition?.searchable ?? false,
        contentExpression: node.spec.content ?? '',
        assetAttributes: [...(definition?.assetAttributes ?? [])],
        attributes: Object.fromEntries(
          Object.entries(node.spec.attrs ?? {}).map(([name, attribute]) => [
            name,
            {
              mutable: name !== 'blockId',
              ...('default' in attribute ? { default: structuredClone(attribute.default) } : {}),
            },
          ]),
        ),
      };
    }),
  };
}
