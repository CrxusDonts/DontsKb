import type { ActorContext } from '@dontskb/shared';
import type { CaptureKind } from '../domain/capture';
export type CaptureEnrichmentStatus = 'pending' | 'extracting' | 'summarizing' | 'ready' | 'unavailable' | 'skipped';
export type CaptureExtractedBody = {
  text: string;
  url: string;
  fetchedAt: string;
  provider: 'tavily';
  truncated: boolean;
};
export type CaptureAiResult = { title: string; summary: string; suggestions: string[]; limitations: string | null };
export type CaptureEnrichmentSummary = {
  status: CaptureEnrichmentStatus;
  title: string | null;
  summary: string | null;
  errorCode: string | null;
};
export type CaptureEnrichment = CaptureEnrichmentSummary & {
  body: CaptureExtractedBody | null;
  result: CaptureAiResult | null;
  updatedAt: string;
};
export type CaptureEnrichmentJob = {
  captureId: string;
  workspaceId: string;
  actorId: string;
  operationId: string;
  sessionId: string;
  rawText: string;
  sourceUrl: string | null;
  kind: CaptureKind;
  trashed: boolean;
  status: CaptureEnrichmentStatus;
  body: CaptureExtractedBody | null;
  result: CaptureAiResult | null;
  conversationId: string | null;
  runId: string | null;
  taskId: string | null;
  errorCode: string | null;
  leaseOwner: string;
  leaseExpiresAt: Date;
};
export type CaptureEnrichmentPatch = Partial<
  Pick<CaptureEnrichmentJob, 'status' | 'body' | 'result' | 'conversationId' | 'runId' | 'taskId' | 'errorCode'>
>;
export abstract class CaptureEnrichmentStore {
  abstract claim(owner: string, now: Date, limit: number): Promise<CaptureEnrichmentJob[]>;
  /** Stop a still-trashed job after its bound Agent has stopped, without publishing material. */
  abstract stopTrashed(job: CaptureEnrichmentJob, now: Date): Promise<boolean>;
  /** Omit releaseAt to retain the lease; null finishes it; a date schedules the next poll. */
  abstract update(
    job: CaptureEnrichmentJob,
    patch: CaptureEnrichmentPatch,
    now: Date,
    releaseAt?: Date | null,
  ): Promise<boolean>;
  abstract get(actor: ActorContext, id: string): Promise<CaptureEnrichment | null>;
  abstract retry(actor: ActorContext, id: string, sessionId: string, operationId: string, now: Date): Promise<void>;
}
