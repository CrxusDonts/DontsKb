import type { EditorBlock, EditorDocument } from './content-schema';

export type AssetReference = {
  assetId: string;
  blockId: string;
};

export function extractAssetReferences(document: EditorDocument): readonly AssetReference[] {
  const references: AssetReference[] = [];

  function visit(node: EditorBlock): void {
    if (node.type === 'assetImage' || node.type === 'attachment') {
      const assetId = node.attrs?.assetId;
      const blockId = node.attrs?.blockId;
      if (typeof assetId === 'string' && typeof blockId === 'string') {
        references.push({ assetId, blockId });
      }
    }
    for (const child of node.content ?? []) visit(child);
  }

  visit(document);
  return references;
}
