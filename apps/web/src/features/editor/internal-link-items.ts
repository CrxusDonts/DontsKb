import type { DocumentTreeItem } from '../workspace/document-tree';

export interface InternalLinkItem {
  documentId: string;
  label: string;
}

function normalize(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
}

function fuzzyIncludes(haystack: string, needle: string): boolean {
  if (needle.length === 0) {
    return true;
  }

  let needleIndex = 0;
  for (const character of haystack) {
    if (character === needle[needleIndex]) {
      needleIndex += 1;
      if (needleIndex === needle.length) {
        return true;
      }
    }
  }
  return false;
}

export function createInternalLinkItems(items: readonly DocumentTreeItem[]): InternalLinkItem[] {
  return items.map((item) => ({
    documentId: item.id,
    label: item.title || 'Untitled',
  }));
}

export function filterInternalLinkItems(
  items: readonly InternalLinkItem[],
  query: string,
): InternalLinkItem[] {
  const normalizedQuery = normalize(query.trim());
  if (normalizedQuery.length === 0) {
    return [...items];
  }
  return items.filter((item) => fuzzyIncludes(normalize(item.label), normalizedQuery));
}
