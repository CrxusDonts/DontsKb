export type { EditorBlock, EditorDocument } from './content-schema';
export { createEmptyDocument, extractPlainText, parseEditorDocument } from './content-schema';
export { contentNodeShapeSchema } from './content-shape';
export {
  CURRENT_CONTENT_SCHEMA_VERSION,
  SUPPORTED_CONTENT_SCHEMA_VERSIONS,
  migrateEditorDocument,
  parseVersionedDocument,
  requireSupportedContentSchemaVersion,
  type ContentSchemaVersion,
} from './content-version';
export { extractAssetReferences, type AssetReference } from './asset-references';
export { normalizeSafeLink } from './safe-link';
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
  Callout,
  calloutAttributesSchema,
  calloutKindSchema,
  parseCalloutAttributes,
  type CalloutAttributes,
  type CalloutKind,
} from './tiptap/callout';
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

export {
  blockLink,
  transformSelectedBlocks,
  moveSelectedBlocksTo,
  type BlockDirection,
  type BlockOperation,
} from './tiptap/block-commands';
export { selectedBlockRange, NodeRangeSelection, isNodeRangeSelection } from './tiptap/block-range-selection';

export {
  fromMarkdown,
  toMarkdown,
  type ConversionWarning,
  type MarkdownContext,
  type MarkdownImportAsset,
  type MarkdownImportContext,
} from './markdown/markdown-codec';

export { validateTableAttributes, validateTableGeometry } from './tiptap/table';
export { supportsBlockConversion, type BlockConversion } from './tiptap/block-conversion';

export { EDITOR_COLORS, isEditorColor, validateColorMark } from './tiptap/text-color';

export { Diagram, diagramAttributesSchema, parseDiagramAttributes } from './tiptap/diagram';
export { Columns, Column, COLUMN_RATIO_PRESETS, validColumnRatios, validateColumns } from './tiptap/columns';

export {
  applyContentOperations,
  contentOperationSchema,
  contentOperationsSchema,
  ContentOperationError,
  type ContentOperation,
  type ContentOperationErrorCode,
} from './content-operations';

export {
  validateContentAttributes,
  validateContentNode,
  validateDocumentContent,
  getContentCapabilities,
  ContentValidationError,
  type ContentValidationIssue,
  type ContentValidationCode,
} from './content-validation';

export { buildImageReplacement, buildDiagramReplacement } from './media-operations';
export { summarizeContentChanges, type ContentChangeSummary, type ContentChangeKind } from './content-change-summary';

export {
  HtmlEmbed,
  htmlEmbedAttributesSchema,
  parseHtmlEmbedAttributes,
  type HtmlEmbedAttributes,
} from './tiptap/html-embed';
export { createContentExtensions, type ContentExtensionOptions } from './tiptap/create-content-extensions';
