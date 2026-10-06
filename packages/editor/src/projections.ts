import { z } from 'zod';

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

export interface DocumentLinkOptions {
  /** Absolute hyperlinks count only when they belong to this application origin. */
  appOrigin?: string | undefined;
}

function parseDocumentHref(
  href: unknown,
  appOrigin?: string,
): Pick<InternalDocumentLink, 'targetDocumentId' | 'targetBlockId'> | null {
  if (typeof href !== 'string') return null;
  const relative = /^\/documents\//.test(href);
  if (!relative && !appOrigin) return null;
  try {
    const origin = new URL(appOrigin ?? 'https://relative.invalid').origin;
    const url = new URL(href, origin);
    if (url.origin !== origin || url.username || url.password || !['http:', 'https:'].includes(url.protocol))
      return null;
    const match = /^\/documents\/([^/]+)\/?$/.exec(url.pathname);
    const id = match?.[1];
    if (!z.uuid().safeParse(id).success) return null;
    return { targetDocumentId: id!.toLowerCase(), targetBlockId: url.searchParams.get('block') || null };
  } catch {
    return null;
  }
}

export function extractInternalDocumentLinks(
  document: EditorDocument,
  { appOrigin }: DocumentLinkOptions = {},
): InternalDocumentLink[] {
  const links: InternalDocumentLink[] = [];
  const seen = new Set<string>();

  function visit(node: EditorBlock, sourceBlockId: string | undefined): void {
    const blockId = node.attrs?.blockId;
    const nextSourceBlockId =
      getContentTypeDefinition(node.type)?.linkSource && typeof blockId === 'string' ? blockId : sourceBlockId;

    if (typeof nextSourceBlockId === 'string') {
      const targets =
        node.type === 'internalLink'
          ? [parseInternalLinkAttributes(node.attrs)]
          : (node.marks ?? [])
              .filter(mark => mark.type === 'link')
              .map(mark => parseDocumentHref(mark.attrs?.href, appOrigin));
      for (const target of targets) {
        if (!target) continue;
        const { targetDocumentId: rawTargetDocumentId, targetBlockId } = target;
        const targetDocumentId = rawTargetDocumentId.toLowerCase();
        const key = JSON.stringify([targetDocumentId, nextSourceBlockId, targetBlockId]);
        if (seen.has(key)) continue;
        seen.add(key);
        links.push({ targetDocumentId, targetBlockId, sourceBlockId: nextSourceBlockId });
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
