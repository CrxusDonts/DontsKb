export type { EditorBlock, EditorDocument } from './content-schema';
export { createEmptyDocument, extractPlainText, parseEditorDocument } from './content-schema';
export { extractAssetReferences, type AssetReference } from './asset-references';
export {
  extractInternalDocumentLinks,
  extractSearchBlocks,
  type InternalDocumentLink,
  type SearchBlock,
} from './projections';
export {
  BLOCK_ID_NODE_TYPES,
  createBlockId,
  duplicateBlockWithFreshIds,
  repairMissingBlockIds,
} from './tiptap/block-id';
export { createEditorExtensions } from './tiptap/create-editor-extensions';
export {
  AssetImage,
  Attachment,
  assetBlockAttributesSchema,
  parseAssetBlockAttributes,
  type AssetBlockAttributes,
} from './tiptap/asset-block';
export {
  InternalLink,
  parseInternalLinkAttributes,
  type InternalLinkAttributes,
} from './tiptap/internal-link';
