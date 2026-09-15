import type { EditorBlock } from '@dontskb/editor';
import { z } from 'zod';
import {
  CONTENT_EDIT_TYPES,
  contentEditSchema,
  contentEditShape,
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
export const agentContentEditSchema = z.preprocess(value => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
  const edit = value as Record<string, unknown>;
  if (
    (edit.type === 'delete' || edit.type === 'move') &&
    typeof edit.blockId === 'string' &&
    edit.blockIds === undefined
  )
    return { ...edit, blockIds: [edit.blockId] };
  return value;
}, contentEditSchema);
export const agentContentEditsSchema = z.array(agentContentEditSchema).max(20);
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
        'Required fields by type: insert=(markdown or blocks)+one anchor; replace=blockId+(markdown or blocks); replace_text=blockId+find+replace; delete=blockId, or blockIds for multiple; move=blockId or blockIds+one anchor; set_attributes=blockId+attributes; set_image=blockId+assetId; set_diagram=blockId+sourceAssetId+previewAssetId.',
    },
    markdown: {
      type: 'string',
      description:
        'Non-empty fragment for insert/replace. Covers headings, paragraphs, lists, task lists, quotes, fenced code (including mermaid), GFM tables, links and emphasis. Never write blockId. Mutually exclusive with blocks; use delete instead of an empty replacement.',
    },
    blocks: {
      type: 'array',
      description:
        'Escape hatch for structures Markdown cannot express (callout, columns, details, table attributes). Node objects with type/attrs/content; omit every blockId. Mutually exclusive with markdown.',
      items: { type: 'object', additionalProperties: true },
    },
    blockId: {
      type: 'string',
      description:
        'Stable target block ID from read_document outline/blocks. Required for every one-block replace, replace_text, delete, move, set_attributes, set_image or set_diagram edit.',
    },
    blockIds: {
      type: 'array',
      description: 'Use only for a multi-block delete or move. For one target use blockId.',
      items: { type: 'string' },
    },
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
