export interface ParsedPreview {
  title: string | null;
  description: string | null;
  siteName: string | null;
  imageUrl: string | null;
  canonicalUrl: string | null;
}
export interface PreviewParser {
  parse(html: string, url: string): Promise<ParsedPreview>;
}
export interface WebFetcher {
  fetchHtml(url: string, signal: AbortSignal): Promise<{ html: string; url: string }>;
}
/** Sources cannot be edited in v1. Aggregate revision changes never invalidate this version. */
export const CAPTURE_SOURCE_REVISION = 1;
export interface PreviewJob {
  captureId: string;
  workspaceId: string;
  sourceRevision: number;
  sourceUrl: string;
  leaseOwner: string;
  leaseExpiresAt: Date;
  attempts: number;
}
export interface PreviewJobStore {
  claimPreviewJobs(owner: string, now: Date, limit: number): Promise<PreviewJob[]>;
  completePreview(job: PreviewJob, preview: ParsedPreview, now: Date): Promise<boolean>;
  failPreview(job: PreviewJob, code: string, retryAt: Date | null, now: Date): Promise<boolean>;
}

export class PreviewFetchError extends Error {
  constructor(
    readonly code:
      | 'blocked_target'
      | 'too_many_redirects'
      | 'too_large'
      | 'non_html'
      | 'http_4xx'
      | 'http_5xx'
      | 'network_error',
  ) {
    super(code);
  }
}
