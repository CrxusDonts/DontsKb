import { getContentTypeDefinition } from './content-definitions';
import type { EditorBlock, EditorDocument } from './content-schema';

export type AssetReference = {
  assetId: string;
  blockId: string;
};

export function extractAssetReferences(document: EditorDocument): readonly AssetReference[] {
  const references: AssetReference[] = [];

  function visit(node: EditorBlock): void {
    const blockId = node.attrs?.blockId;
    if (typeof blockId === 'string') {
      for (const attribute of getContentTypeDefinition(node.type)?.assetAttributes ?? []) {
        const assetId = node.attrs?.[attribute];
        if (typeof assetId === 'string') references.push({ assetId, blockId });
      }
    }
    for (const child of node.content ?? []) visit(child);
  }

  visit(document);
  return references;
}
