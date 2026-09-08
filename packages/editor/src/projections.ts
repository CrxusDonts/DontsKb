import { getContentTypeDefinition, projectNodeText } from './content-definitions';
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

export function extractInternalDocumentLinks(document: EditorDocument): InternalDocumentLink[] {
  const links: InternalDocumentLink[] = [];
  const seen = new Set<string>();

  function visit(node: EditorBlock, sourceBlockId: string | undefined): void {
    const blockId = node.attrs?.blockId;
    const nextSourceBlockId = getContentTypeDefinition(node.type)?.linkSource && typeof blockId === 'string'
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
    if (getContentTypeDefinition(node.type)?.searchable) {
      const blockId = node.attrs?.blockId;
      const text = projectNodeText(node, 'search');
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
