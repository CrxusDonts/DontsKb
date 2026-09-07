import type { EditorBlock, EditorDocument } from './content-schema';
import { parseInternalLinkAttributes } from './tiptap/internal-link';

export interface InternalDocumentLink {
  targetDocumentId: string;
  targetBlockId: string | null;
  sourceBlockId: string;
}

export interface SearchBlock {
  blockId: string;
  text: string;
}

const TEXTBLOCK_TYPES = new Set(['paragraph', 'heading', 'codeBlock', 'detailsSummary']);
const ASSET_TEXT_TYPES = new Set(['assetImage', 'attachment', 'diagram']);

function plainText(node: EditorBlock): string {
  if (node.type === 'text') {
    return node.text ?? '';
  }
  if (node.type === 'hardBreak') {
    return '\n';
  }
  if (node.type === 'internalLink') {
    return parseInternalLinkAttributes(node.attrs).label;
  }
  if (node.type === 'assetImage') {
    const alt = node.attrs?.alt;
    return typeof alt === 'string' && alt.length > 0 ? alt : String(node.attrs?.filename ?? '');
  }
  if (node.type === 'diagram') return String(node.attrs?.title ?? '图表');
  if (node.type === 'attachment') {
    return String(node.attrs?.filename ?? '');
  }
  return (node.content ?? []).map(plainText).join('');
}

export function extractInternalDocumentLinks(document: EditorDocument): InternalDocumentLink[] {
  const links: InternalDocumentLink[] = [];
  const seen = new Set<string>();

  function visit(node: EditorBlock, sourceBlockId: string | undefined): void {
    const blockId = node.attrs?.blockId;
    const nextSourceBlockId = TEXTBLOCK_TYPES.has(node.type) && typeof blockId === 'string'
      ? blockId
      : sourceBlockId;

    if (node.type === 'internalLink' && typeof sourceBlockId === 'string') {
      const { targetDocumentId, targetBlockId } = parseInternalLinkAttributes(node.attrs);
      const key = JSON.stringify([targetDocumentId, sourceBlockId, targetBlockId]);
      if (!seen.has(key)) {
        seen.add(key);
        links.push({ targetDocumentId, targetBlockId, sourceBlockId });
      }
    }

    for (const child of node.content ?? []) {
      visit(child, nextSourceBlockId);
    }
  }

  visit(document, undefined);
  return links;
}

export function extractSearchBlocks(document: EditorDocument): SearchBlock[] {
  const blocks: SearchBlock[] = [];

  function visit(node: EditorBlock): void {
    if (TEXTBLOCK_TYPES.has(node.type) || ASSET_TEXT_TYPES.has(node.type)) {
      const blockId = node.attrs?.blockId;
      const text = plainText(node);
      if (typeof blockId === 'string' && text.length > 0) {
        blocks.push({ blockId, text });
      }
      return;
    }

    for (const child of node.content ?? []) {
      visit(child);
    }
  }

  visit(document);
  return blocks;
}
