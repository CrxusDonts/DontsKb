import { type EditorDocument, extractInternalDocumentLinks, extractSearchBlocks } from '@dontskb/editor';
import type { DocumentTreeItem } from '../../workspace/tree/document-tree';
import type { Backlink } from './use-backlinks';

export interface ReferenceLocation {
  documentId: string;
  blockId: string;
  excerpt: string;
  targetBlockId: string | null;
}
export interface ReferencePage {
  documentId: string;
  title: string;
  locations: ReferenceLocation[];
}
export interface ReferenceTargets {
  items: readonly DocumentTreeItem[];
  isPending: boolean;
  error: Error | null;
  retry: () => void;
}

export function groupBacklinks(items: readonly Backlink[]): ReferencePage[] {
  const pages = new Map<string, ReferencePage>();
  for (const item of items) {
    let page = pages.get(item.sourceDocumentId);
    if (!page) {
      page = { documentId: item.sourceDocumentId, title: item.sourceTitle, locations: [] };
      pages.set(page.documentId, page);
    }
    page.locations.push({
      documentId: item.sourceDocumentId,
      blockId: item.sourceBlockId,
      targetBlockId: item.targetBlockId,
      excerpt: item.sourceExcerpt || '查看引用所在段落',
    });
  }
  return [...pages.values()];
}

export function outgoingReferences(
  documentId: string,
  content: EditorDocument,
  targets: readonly DocumentTreeItem[],
  appOrigin: string,
): ReferencePage[] {
  const active = new Map(targets.map(item => [item.id, item]));
  const excerpts = new Map(extractSearchBlocks(content).map(block => [block.blockId, block.text]));
  const pages = new Map<string, ReferencePage>();
  for (const link of extractInternalDocumentLinks(content, { appOrigin })) {
    const target = active.get(link.targetDocumentId);
    if (!target) continue;
    let page = pages.get(target.id);
    if (!page) {
      page = { documentId: target.id, title: target.title, locations: [] };
      pages.set(target.id, page);
    }
    page.locations.push({
      documentId,
      blockId: link.sourceBlockId,
      targetBlockId: link.targetBlockId,
      excerpt: excerpts.get(link.sourceBlockId)?.slice(0, 240) || '查看引用所在段落',
    });
  }
  return [...pages.values()];
}
