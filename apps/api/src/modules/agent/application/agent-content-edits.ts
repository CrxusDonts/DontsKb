import type { EditorBlock } from '@dontskb/editor';
import {
  CONTENT_EDIT_TYPES,
  contentEditSchema,
  contentEditShape,
  contentEditsSchema,
  convertContentEdits as convertContentEditsShared,
  convertContentFragment as convertContentFragmentShared,
  type ContentCompileResult,
  type ContentEdit,
  type ContentEditWarning,
} from '../../knowledge/application/content-edits';
import { ContentProtocolError } from '../../knowledge/application/content-protocol-errors';
import { AgentToolFailure, parseToolArguments, type AgentToolFailureDetail } from './agent-tool-failure';

function toToolFailure(error: unknown): never {
  // The constructor's code union is the compile-time check that every shared failure code maps onto the tool surface.
  if (error instanceof ContentProtocolError)
    throw new AgentToolFailure(error.code, error.detail as AgentToolFailureDetail | undefined);
  throw error;
}

/** Model-facing content protocol re-exported over the shared knowledge compilation capability. */
export const AGENT_CONTENT_EDIT_TYPES = CONTENT_EDIT_TYPES;
export const agentContentEditShape = contentEditShape;
export const agentContentEditSchema = contentEditSchema;
export const agentContentEditsSchema = contentEditsSchema;
export type AgentContentEdit = ContentEdit;
export type AgentContentEditWarning = ContentEditWarning;
export type AgentContentEditResult = ContentCompileResult;

/** Published to the model verbatim; a unit test keeps these keys in step with agentContentEditShape. */
export const agentContentEditJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['type'],
  properties: {
    type: {
      type: 'string',
      enum: AGENT_CONTENT_EDIT_TYPES,
      description:
        'insert=new blocks at an anchor; replace=rewrite one block; replace_text=exact string swap inside one block; delete; move; set_attributes; set_image; set_diagram.',
    },
    markdown: {
      type: 'string',
      description:
        'Fragment for insert/replace. Covers headings, paragraphs, lists, task lists, quotes, fenced code (including mermaid), GFM tables, links and emphasis. Never write blockId. Mutually exclusive with blocks.',
    },
    blocks: {
      type: 'array',
      description:
        'Escape hatch for structures Markdown cannot express (callout, columns, details, table attributes). Node objects with type/attrs/content; omit every blockId. Mutually exclusive with markdown.',
      items: { type: 'object', additionalProperties: true },
    },
    blockId: { type: 'string', description: 'Stable target block ID from read_document outline/blocks.' },
    blockIds: { type: 'array', description: 'Target block IDs for delete and move.', items: { type: 'string' } },
    find: { type: 'string', description: 'Exact literal text to locate for replace_text.' },
    replace: { type: 'string', description: 'Replacement text for replace_text; an empty string deletes the match.' },
    replaceAll: {
      type: 'boolean',
      description: 'Required when find matches more than once. Applies to every match inside the target block subtree.',
    },
    afterBlockId: { type: 'string', description: 'Anchor: place immediately after this block. One anchor form only.' },
    beforeBlockId: {
      type: 'string',
      description: 'Anchor: place immediately before this block. One anchor form only.',
    },
    parentBlockId: {
      type: 'string',
      description: 'Anchor: place inside this block. Omit to mean the document root. Combine with at.',
    },
    at: { type: 'string', enum: ['start', 'end'], description: 'Where inside the anchored parent; defaults to end.' },
    attributes: {
      type: 'object',
      description:
        'Attribute patch for set_attributes, merged with the current attributes. blockId is immutable and rejected.',
      additionalProperties: true,
    },
    assetId: { type: 'string', description: 'Workspace asset UUID for set_image.' },
    sourceAssetId: { type: 'string', description: 'Draw.io source asset UUID for set_diagram.' },
    previewAssetId: {
      type: 'string',
      description: 'Rendered preview asset UUID for set_diagram; must differ from sourceAssetId.',
    },
  },
} as const;

export function parseContentEdits(value: unknown): AgentContentEdit[] {
  return parseToolArguments(agentContentEditsSchema, value);
}

/** Markdown or model-supplied structure to identified blocks. Identity is always assigned here, never accepted. */
export function convertContentFragment(
  fragment: { markdown?: string | undefined; blocks?: readonly EditorBlock[] | undefined },
  editIndex = 0,
): { blocks: EditorBlock[]; warnings: AgentContentEditWarning[] } {
  try {
    return convertContentFragmentShared(fragment, editIndex);
  } catch (error) {
    toToolFailure(error);
  }
}

export function convertContentEdits(
  content: import('@dontskb/editor').EditorDocument,
  edits: readonly AgentContentEdit[],
): AgentContentEditResult {
  try {
    return convertContentEditsShared(content, edits);
  } catch (error) {
    toToolFailure(error);
  }
}
