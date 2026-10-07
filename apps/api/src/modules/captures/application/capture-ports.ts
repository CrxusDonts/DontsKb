import type { ActorContext } from '@dontskb/shared';
import type {
  Capture,
  CaptureKind,
  CapturePreviewStatus,
  CaptureSource,
  CaptureOrganizationState,
} from '../domain/capture';
import type { CaptureEnrichmentSummary } from './capture-enrichment-ports';
import type { CaptureRepository } from '../domain/capture-repository';

export interface CaptureReceipt {
  captureId: string;
  revision: number;
  previewStatus: CapturePreviewStatus;
  duplicateUrl: boolean;
  webPath: string;
}
export interface CaptureOrganization {
  linkedDocumentCount: number;
  generatedDocumentCount: number;
  trashedDocumentCount: number;
}
export interface CaptureListing extends Capture {
  enrichment?: CaptureEnrichmentSummary | null;
  organization: CaptureOrganization;
  assetIds: string[];
}
export interface CaptureDetail extends Capture {
  enrichment?: CaptureEnrichmentSummary | null;
  organization?: CaptureOrganization;

  displayTitle: string;
  assetIds: string[];
}
export interface CapturePage {
  items: CaptureDetail[];
  nextCursor: string | null;
}
export interface CaptureListInput {
  organizationState?: CaptureOrganizationState | undefined;
  trashed?: boolean | undefined;
  unorganized?: boolean | undefined;
  kind?: CaptureKind | undefined;
  source?: CaptureSource | undefined;
  query?: string | undefined;
  cursor?: string | undefined;
  limit?: number | undefined;
}
export interface CaptureListQuery {
  organizationState?: CaptureOrganizationState;
  trashed: boolean;
  unorganized: boolean;
  kind?: CaptureKind;
  source?: CaptureSource;
  query: string;
  limit: number;
  cursor?: { createdAt: Date; captureId: string };
}
export type CaptureMutation = {
  userTitle?: string | null;
  note?: string | null;
  trashedAt?: Date | null;
  updatedAt: Date;
};
export interface CaptureStore extends CaptureRepository {
  isMember(actor: ActorContext): Promise<boolean>;
  create(
    capture: Capture,
    requestHash: string,
    assetIds: readonly string[],
    sessionId?: string,
  ): Promise<{ receipt: CaptureReceipt; created: boolean }>;
  assetIds(workspaceId: string, captureId: string): Promise<string[]>;
  list(actor: ActorContext, query: CaptureListQuery): Promise<CaptureListing[]>;
  update(actor: ActorContext, id: string, baseRevision: number, mutation: CaptureMutation): Promise<CaptureReceipt>;
}
