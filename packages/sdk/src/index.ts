export type { AssetAccessBatch, AssetMetadata, AssetOptions, AssetUpload, DiagramAssets } from './assets.js';
export type {
  CaptureDetail,
  CaptureDocumentCommitInput,
  CaptureDocumentPreview,
  CaptureDocumentPreviewInput,
  CaptureDocumentReceipt,
  CaptureListQuery,
  CapturePage,
  CaptureReceipt,
  CaptureRequestOptions,
  CaptureRevisionInput,
  CreateCaptureInput,
  UpdateCaptureInput,
} from './captures.js';
export type { ChangeJournal, ChangeRequest, ChangeResult, PrepareChangeInput, PreparedChange } from './changes.js';
export { ChangeJournalError } from './changes.js';
export type { DontsKbClient, DontsKbClientOptions } from './client.js';
export { createDontsKbClient } from './client.js';
export type { DeviceApprovalOptions, DeviceAuthorizationGrant, DeviceRequestOptions } from './device.js';
export type {
  CreateDocumentInput,
  DocumentBlocksQuery,
  DocumentCompileInput,
  DocumentContentQuery,
  DocumentLifecycleInput,
  DocumentRequestOptions,
  DocumentVersionsQuery,
  MoveDocumentInput,
  SearchQuery,
} from './documents.js';
export type { SdkErrorKind } from './errors.js';
export { SdkError } from './errors.js';
export type { HtmlPresentation, ImagePresentation, MediaBlock } from './media.js';
export { attachmentAttributesPatch, attachmentBlock, diagramBlock, htmlBlock, imageBlock } from './media.js';
export type { Identity, SessionAccessRecord, SessionRecord, SessionStore } from './session.js';
