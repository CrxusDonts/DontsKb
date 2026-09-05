export type { EditorBlock, EditorDocument } from './content-schema';
export { createEmptyDocument, extractPlainText, parseEditorDocument } from './content-schema';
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
  InternalLink,
  parseInternalLinkAttributes,
  type InternalLinkAttributes,
} from './tiptap/internal-link';
