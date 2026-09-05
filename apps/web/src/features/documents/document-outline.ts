import type { EditorBlock, EditorDocument } from '@dontskb/editor';

export type DocumentOutlineEntry = {
  blockId: string;
  title: string;
  level: number;
};

function textContent(node: EditorBlock): string {
  if (node.type === 'text') return node.text ?? '';
  return (node.content ?? []).map(textContent).join('');
}

export function deriveDocumentOutline(document: EditorDocument): readonly DocumentOutlineEntry[] {
  const entries: DocumentOutlineEntry[] = [];
  const visit = (node: EditorBlock): void => {
    if (node.type === 'heading') {
      const blockId = node.attrs?.blockId;
      const level = node.attrs?.level;
      const title = textContent(node).trim();
      if (typeof blockId === 'string' && blockId.length > 0 && typeof level === 'number' && title.length > 0) {
        entries.push({ blockId, title, level });
      }
    }
    for (const child of node.content ?? []) visit(child);
  };
  visit(document);
  return entries;
}
