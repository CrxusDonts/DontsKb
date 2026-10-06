import type { ActorContext } from '@dontskb/shared';
import type { CaptureOrganizationState } from '../domain/capture';
export type CaptureSelection = { id: string; baseRevision: number }[];
export type CaptureBatchInput = {
  clientOperationId: string;
  items: CaptureSelection;
  action: 'archive' | 'restore' | 'link';
  documentId?: string | undefined;
};
export type CaptureBatchReceipt = {
  clientOperationId: string;
  items: { id: string; revision: number; organizationState: CaptureOrganizationState }[];
};
export type CaptureMergeInput = {
  clientOperationId: string;
  items: CaptureSelection;
  title: string;
  parentId: string | null;
};
export type CaptureMergePreview = CaptureMergeInput & { markdown: string; digest: string };
export type CaptureMergeReceipt = CaptureBatchReceipt & { documentId: string; webPath: string };
export type CaptureSuggestionBinding = { conversationId: string; runId: string; taskId: string };
export interface CaptureWorkflowPort {
  batch(actor: ActorContext, input: CaptureBatchInput): Promise<CaptureBatchReceipt>;
  mergePreview(actor: ActorContext, input: CaptureMergeInput, synthesis?: string): Promise<CaptureMergePreview>;
  mergeCommit(actor: ActorContext, clientOperationId: string, digest: string): Promise<CaptureMergeReceipt>;
  readPreview(
    actor: ActorContext,
    clientOperationId: string,
  ): Promise<{ preview: CaptureMergePreview; suggestion?: CaptureSuggestionBinding }>;
  bindSuggestion(actor: ActorContext, clientOperationId: string, binding: CaptureSuggestionBinding): Promise<void>;
}
