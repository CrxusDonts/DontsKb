import { createHash } from 'node:crypto';
import { extractPlainText, parseEditorDocument, toMarkdown, type EditorBlock } from '@dontskb/editor';
import { ContentProtocolError } from './content-protocol-errors';

/**
 * Bounded, cursor-paginated reading of a document snapshot. Pure over the given
 * content: cursors bind to the full snapshot they were issued from, so any
 * change to revision or content invalidates them with revision_conflict.
 */
export const CONTENT_VIEW_PAGINATED_CHARACTERS = 12_000;
export type ContentViewName = 'markdown' | 'outline' | 'blocks';
export type ContentViewOptions = {
  view?: string | undefined;
  blockId?: string | undefined;
  cursor?: string | undefined;
};
export type ContentSnapshot = { documentId: string; revision: number; title?: string; content: unknown };
export type ContentBlockRow = { blockId: string; parentBlockId: string | null; block: EditorBlock };
export type ContentViewResult = {
  documentId: string;
  revision: number;
  title?: string;
  view: ContentViewName;
  totalBlocks: number;
  items?: ContentBlockRow[];
  text?: string;
  totalCharacters?: number;
  nextCursor: string | null;
};

function hash(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 24);
}
function entries(content: unknown): ContentBlockRow[] {
  const rows: ContentBlockRow[] = [];
  const visit = (node: EditorBlock, parentBlockId: string | null) => {
    const id = typeof node.attrs?.blockId === 'string' ? node.attrs.blockId : null;
    if (id) rows.push({ blockId: id, parentBlockId, block: node });
    for (const child of node.content ?? []) visit(child, id ?? parentBlockId);
  };
  visit(parseEditorDocument(content), null);
  return rows;
}
function ownText(block: EditorBlock) {
  // Child blocks get their own rows. Inline marks and links still contribute their text.
  return extractPlainText({
    type: 'doc',
    content: [{ ...block, content: (block.content ?? []).filter(node => !node.attrs?.blockId) }],
  });
}
export function contentViewBlockRows(content: unknown): ContentBlockRow[] {
  return entries(content);
}
/** Outline preview text for one block: own text plus the media attributes the model needs. */
export function outlineRowText(row: ContentBlockRow): string {
  const preview = ownText(row.block);
  const media = ['assetId', 'sourceAssetId', 'previewAssetId'].flatMap(key =>
    typeof row.block.attrs?.[key] === 'string' ? [`${key}=${row.block.attrs[key]}`] : [],
  );
  return `[${row.blockId} ${row.block.type}${row.parentBlockId ? ` parent=${row.parentBlockId}` : ''}] ${preview.slice(0, 100)}${media.length ? ` (${media.join(', ')})` : ''}\n`;
}

export function readContentView(source: ContentSnapshot, options: ContentViewOptions = {}): ContentViewResult {
  const view = options.view ?? 'markdown';
  if (!['markdown', 'outline', 'blocks'].includes(view)) throw new ContentProtocolError('invalid_arguments');
  const all = entries(source.content);
  const selected = options.blockId ? all.find(item => item.blockId === options.blockId) : undefined;
  if (options.blockId && !selected) throw new ContentProtocolError('not_found');
  const rows = selected ? entries({ type: 'doc', content: [selected.block] }) : all;
  const binding = hash({ source, view, blockId: options.blockId });
  let offset = 0;
  if (options.cursor) {
    try {
      if (options.cursor.length > 512) throw new Error();
      const parsed = JSON.parse(Buffer.from(options.cursor, 'base64url').toString('utf8')) as {
        binding?: unknown;
        offset?: unknown;
      };
      if (parsed.binding !== binding) throw new ContentProtocolError('revision_conflict');
      if (typeof parsed.offset !== 'number' || !Number.isSafeInteger(parsed.offset) || parsed.offset < 0)
        throw new Error();
      offset = parsed.offset;
    } catch (error) {
      if (error instanceof ContentProtocolError) throw error;
      throw new ContentProtocolError('invalid_arguments');
    }
  }
  const next = (position: number) => Buffer.from(JSON.stringify({ binding, offset: position })).toString('base64url');
  const base = {
    documentId: source.documentId,
    revision: source.revision,
    ...(source.title === undefined ? {} : { title: source.title }),
    view: view as ContentViewName,
    totalBlocks: rows.length,
  };
  if (view === 'blocks') {
    // Return complete subtree objects. Never split JSON or silently discard nested content.
    const roots = rows.filter(row => row.parentBlockId === null);
    if (offset > roots.length) throw new ContentProtocolError('invalid_arguments');
    const items: ContentBlockRow[] = [];
    let size = 0;
    let position = offset;
    while (position < roots.length) {
      const item = roots[position]!;
      const length = JSON.stringify(item).length;
      if (length > CONTENT_VIEW_PAGINATED_CHARACTERS && !items.length)
        throw new ContentProtocolError('result_too_large');
      if (size + length > CONTENT_VIEW_PAGINATED_CHARACTERS) break;
      items.push(item);
      size += length;
      position++;
    }
    return { ...base, items, text: '', nextCursor: position < roots.length ? next(position) : null };
  }
  const text =
    view === 'markdown'
      ? toMarkdown(parseEditorDocument(selected ? { type: 'doc', content: [selected.block] } : source.content), {
          assetHref: id => `/assets/${encodeURIComponent(id)}`,
          documentHref: (id, block) =>
            `/documents/${encodeURIComponent(id)}${block ? `#block-${encodeURIComponent(block)}` : ''}`,
        }).markdown
      : rows.map(outlineRowText).join('');
  if (offset > text.length) throw new ContentProtocolError('invalid_arguments');
  let end = Math.min(offset + CONTENT_VIEW_PAGINATED_CHARACTERS, text.length);
  if (end < text.length && /[\uD800-\uDBFF]/.test(text.charAt(end - 1))) end--;
  return {
    ...base,
    text: text.slice(offset, end),
    nextCursor: end < text.length ? next(end) : null,
    totalCharacters: text.length,
  };
}
