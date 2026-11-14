import {
  BLOCK_ID_NODE_TYPES,
  CURRENT_CONTENT_SCHEMA_VERSION,
  duplicateBlockWithFreshIds,
  type EditorBlock,
  normalizeSafeLink,
  parseAssetBlockAttributes,
  parseCalloutAttributes,
  parseDiagramAttributes,
  parseInternalLinkAttributes,
  validateColorMark,
  validateColumns,
  validateContentAttributes,
  validateTableAttributes,
  validateTableGeometry,
} from '@dontskb/editor';
import { Fragment, type Node as ProseMirrorNode, type Schema, Slice } from '@tiptap/pm/model';
import { getPlatform } from '../../../platform/runtime';

const blockIdNodeTypes = new Set<string>(BLOCK_ID_NODE_TYPES);
const internalClipboardFormat = 'dontskb-prosemirror-slice';
const internalClipboardTransportVersion = 1;

export const INTERNAL_CLIPBOARD_MIME = 'application/x-dontskb-prosemirror-slice+json';

interface InternalClipboardPayload {
  format: typeof internalClipboardFormat;
  transportVersion: typeof internalClipboardTransportVersion;
  origin: string;
  workspaceId: string;
  contentSchemaVersion: typeof CURRENT_CONTENT_SCHEMA_VERSION;
  slice: {
    content: unknown[];
    openStart: number;
    openEnd: number;
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  const keys = Object.keys(value);
  return keys.length === allowed.length && keys.every(key => allowed.includes(key));
}

function validateCanonicalMarkAttributes(type: string, attrs: Record<string, unknown> | undefined): void {
  validateColorMark(type, attrs);
  if (type !== 'link') return;
  if (typeof attrs?.href !== 'string' || normalizeSafeLink(attrs.href) === null) {
    throw new Error('Unsafe clipboard link.');
  }
  for (const name of ['target', 'rel', 'class', 'title']) {
    if (attrs?.[name] !== undefined && attrs[name] !== null && typeof attrs[name] !== 'string') {
      throw new Error('Invalid clipboard link attribute.');
    }
  }
}

function validateClipboardNode(value: unknown, schema: Schema, blockIds: Set<string>): EditorBlock {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(
      value,
      ['type', 'attrs', 'content', 'text', 'marks'].filter(key => key in value),
    )
  ) {
    throw new Error('Invalid clipboard node.');
  }
  if (typeof value.type !== 'string' || schema.nodes[value.type] === undefined) {
    throw new Error('Unknown clipboard node.');
  }
  if (value.attrs !== undefined && !isRecord(value.attrs)) {
    throw new Error('Invalid clipboard node attributes.');
  }
  const nodeType = schema.nodes[value.type]!;
  for (const attributeName of Object.keys(value.attrs ?? {})) {
    if (!(attributeName in (nodeType.spec.attrs ?? {}))) {
      throw new Error('Unknown clipboard node attribute.');
    }
  }
  if (validateContentAttributes(value.type, value.attrs ?? {}).length > 0)
    throw new Error('Invalid clipboard node attributes.');
  validateTableAttributes(value as EditorBlock);
  if (blockIdNodeTypes.has(value.type)) {
    const blockId = value.attrs?.blockId;
    if (typeof blockId !== 'string' || blockId.trim().length === 0 || blockIds.has(blockId)) {
      throw new Error('Invalid clipboard block identity.');
    }
    blockIds.add(blockId);
  }
  if (value.type === 'assetImage' || value.type === 'attachment') {
    parseAssetBlockAttributes(value.attrs);
  } else if (value.type === 'diagram') {
    parseDiagramAttributes(value.attrs);
  } else if (value.type === 'internalLink') {
    parseInternalLinkAttributes(value.attrs);
  } else if (value.type === 'callout') {
    parseCalloutAttributes(value.attrs);
  }
  if (value.content !== undefined && !Array.isArray(value.content)) {
    throw new Error('Invalid clipboard node content.');
  }
  for (const child of value.content ?? []) validateClipboardNode(child, schema, blockIds);
  if (value.marks !== undefined && !Array.isArray(value.marks)) {
    throw new Error('Invalid clipboard marks.');
  }
  for (const mark of value.marks ?? []) {
    if (
      !isRecord(mark) ||
      !hasOnlyKeys(
        mark,
        ['type', 'attrs'].filter(key => key in mark),
      ) ||
      typeof mark.type !== 'string'
    ) {
      throw new Error('Invalid clipboard mark.');
    }
    const markType = schema.marks[mark.type];
    if (markType === undefined || (mark.attrs !== undefined && !isRecord(mark.attrs))) {
      throw new Error('Unknown clipboard mark.');
    }
    for (const attributeName of Object.keys(mark.attrs ?? {})) {
      if (!(attributeName in (markType.spec.attrs ?? {}))) {
        throw new Error('Unknown clipboard mark attribute.');
      }
    }
    validateCanonicalMarkAttributes(mark.type, mark.attrs);
  }
  const node = value as EditorBlock;
  const parsedNode = schema.nodeFromJSON(node);
  parsedNode.check();
  if (node.type === 'table') validateTableGeometry(parsedNode);
  return node;
}

function validatedSlice(value: unknown, schema: Schema): Slice {
  if (!isRecord(value) || !hasOnlyKeys(value, ['content', 'openStart', 'openEnd'])) {
    throw new Error('Invalid clipboard Slice.');
  }
  if (!Array.isArray(value.content) || !Number.isSafeInteger(value.openStart) || !Number.isSafeInteger(value.openEnd)) {
    throw new Error('Invalid clipboard Slice bounds.');
  }
  const openStart = value.openStart as number;
  const openEnd = value.openEnd as number;
  if (openStart < 0 || openEnd < 0) throw new Error('Invalid clipboard Slice bounds.');
  const blockIds = new Set<string>();
  const blocks = value.content.map(node => validateClipboardNode(node, schema, blockIds));
  if (blocks.some(block => block.type === 'columns' && !validateColumns(block)))
    throw new Error('Invalid clipboard columns.');
  const fragment = Fragment.fromArray(blocks.map(node => schema.nodeFromJSON(node)));
  const maximum = Slice.maxOpen(fragment);
  if (openStart > maximum.openStart || openEnd > maximum.openEnd) {
    throw new Error('Invalid clipboard Slice openness.');
  }
  return new Slice(fragment, openStart, openEnd);
}

export function payloadForSlice(slice: Slice, workspaceId: string, origin: string): InternalClipboardPayload {
  return {
    format: internalClipboardFormat,
    transportVersion: internalClipboardTransportVersion,
    origin,
    workspaceId,
    contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
    slice: {
      content: slice.content.toJSON(),
      openStart: slice.openStart,
      openEnd: slice.openEnd,
    },
  };
}

export function readInternalSlice(
  candidates: readonly string[],
  schema: Schema,
  workspaceId: string,
  origin: string,
): Slice | null {
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const payload: unknown = JSON.parse(candidate);
      if (
        !isRecord(payload) ||
        !hasOnlyKeys(payload, [
          'format',
          'transportVersion',
          'origin',
          'workspaceId',
          'contentSchemaVersion',
          'slice',
        ]) ||
        payload.format !== internalClipboardFormat ||
        payload.transportVersion !== internalClipboardTransportVersion ||
        payload.origin !== origin ||
        payload.workspaceId !== workspaceId ||
        (payload.contentSchemaVersion !== 5 &&
          payload.contentSchemaVersion !== 6 &&
          payload.contentSchemaVersion !== 7 &&
          payload.contentSchemaVersion !== CURRENT_CONTENT_SCHEMA_VERSION)
      ) {
        continue;
      }
      if (payload.contentSchemaVersion === 5) {
        const hasFutureNodes = (value: unknown): boolean => {
          if (!isRecord(value)) return false;
          return (
            ['columns', 'column', 'diagram'].includes(String(value.type)) ||
            (value.type === 'assetImage' &&
              isRecord(value.attrs) &&
              ('widthPercent' in value.attrs || 'alignment' in value.attrs)) ||
            (Array.isArray(value.content) && value.content.some(hasFutureNodes))
          );
        };
        if (hasFutureNodes(payload.slice)) continue;
      }
      if (payload.contentSchemaVersion === 6) {
        const hasNewLayout = (value: unknown): boolean =>
          isRecord(value) &&
          ((value.type === 'diagram' &&
            isRecord(value.attrs) &&
            ('widthPercent' in value.attrs || 'alignment' in value.attrs)) ||
            (Array.isArray(value.content) && value.content.some(hasNewLayout)));
        if (hasNewLayout(payload.slice)) continue;
      }
      if (payload.contentSchemaVersion !== CURRENT_CONTENT_SCHEMA_VERSION) {
        const containsHtml = (value: unknown): boolean =>
          isRecord(value) &&
          (value.type === 'htmlEmbed' || (Array.isArray(value.content) && value.content.some(containsHtml)));
        if (containsHtml(payload.slice)) continue;
      }
      const slice = validatedSlice(payload.slice, schema);
      const freshContent = slice.content.toJSON().map((node: EditorBlock) => duplicateBlockWithFreshIds(node));
      return validatedSlice({ content: freshContent, openStart: slice.openStart, openEnd: slice.openEnd }, schema);
    } catch {
      // An untrusted or future payload must fall through to ordinary HTML/text.
    }
  }
  return null;
}

function nodePlainText(node: ProseMirrorNode): string {
  if (node.isText) return node.text ?? '';
  if (node.type.name === 'hardBreak') return '\n';
  if (node.type.name === 'internalLink') {
    const link = parseInternalLinkAttributes(node.attrs);
    const block = link.targetBlockId === null ? '' : `?block=${encodeURIComponent(link.targetBlockId)}`;
    return `${link.label} (${new URL(`/documents/${link.targetDocumentId}${block}`, getPlatform().apiOrigin).href})`;
  }
  if (node.type.name === 'assetImage') {
    const asset = parseAssetBlockAttributes(node.attrs);
    return asset.alt?.trim() || asset.filename;
  }
  if (node.type.name === 'diagram') return parseDiagramAttributes(node.attrs).title;
  if (node.type.name === 'attachment') return parseAssetBlockAttributes(node.attrs).filename;
  const children: string[] = [];
  node.forEach(child => children.push(nodePlainText(child)));
  return children.join(node.type.name === 'tableRow' ? '\t' : node.inlineContent ? '' : '\n');
}

export function plainTextForSlice(slice: Slice, fallback: string): string {
  try {
    const blocks: string[] = [];
    slice.content.forEach(node => blocks.push(nodePlainText(node)));
    return blocks.join('\n\n');
  } catch {
    return fallback;
  }
}
