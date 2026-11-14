import type { ContentOperation } from './content-operations';
import type { EditorBlock } from './content-schema';
import { parseAssetBlockAttributes } from './tiptap/asset-block';
import { parseDiagramAttributes } from './tiptap/diagram';

/** 只修改元数据，保留块 ID 和展示方式。 */
export function buildImageReplacement(
  node: EditorBlock,
  asset: { id: string; filename: string; mimeType: string; size: number },
): ContentOperation {
  if (node.type !== 'assetImage') throw new Error('Image replacement requires an assetImage block.');
  const current = parseAssetBlockAttributes(node.attrs);
  if (!/^image\/[a-z0-9][a-z0-9.+-]*$/i.test(asset.mimeType))
    throw new Error('Image replacement requires an image asset.');
  const attributes = { assetId: asset.id, filename: asset.filename, mimeType: asset.mimeType, size: asset.size };
  parseAssetBlockAttributes({ ...current, ...attributes });
  return { type: 'updateBlockAttributes', blockId: current.blockId, attributes };
}

/** 同时更新源码和预览，并保留已有图表标题。 */
export function buildDiagramReplacement(
  node: EditorBlock,
  source: { id: string; mimeType: string },
  preview: { id: string; mimeType: string },
): ContentOperation {
  if (node.type !== 'diagram') throw new Error('Diagram replacement requires a diagram block.');
  const current = parseDiagramAttributes(node.attrs);
  if (source.mimeType !== 'text/plain' || preview.mimeType !== 'image/png') {
    throw new Error('Diagram replacement requires a text source and PNG preview.');
  }
  const attributes = { sourceAssetId: source.id, previewAssetId: preview.id };
  parseDiagramAttributes({ ...current, ...attributes });
  return { type: 'updateBlockAttributes', blockId: current.blockId, attributes };
}
