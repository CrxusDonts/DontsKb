export { createDontsKbClient } from './client.js';
export type { DontsKbClient, DontsKbClientOptions } from './client.js';
export { SdkError } from './errors.js';
export type { SdkErrorKind } from './errors.js';
export { ChangeJournalError } from './changes.js';
export type { ChangeJournal, ChangeRequest, ChangeResult, PreparedChange, PrepareChangeInput } from './changes.js';
export type { Identity, SessionStore, SessionRecord } from './session.js';
export type { DeviceAuthorizationGrant, DeviceApprovalOptions, DeviceRequestOptions } from './device.js';
export type {
  CreateDocumentInput,
  MoveDocumentInput,
  DocumentLifecycleInput,
  DocumentBlocksQuery,
  DocumentContentQuery,
  DocumentCompileInput,
  DocumentVersionsQuery,
  SearchQuery,
  DocumentRequestOptions,
} from './documents.js';
export type { AssetMetadata, AssetUpload, AssetOptions, DiagramAssets, AssetAccessBatch } from './assets.js';
export { imageBlock, diagramBlock, attachmentBlock, attachmentAttributesPatch } from './media.js';
export type { MediaBlock, ImagePresentation } from './media.js';
