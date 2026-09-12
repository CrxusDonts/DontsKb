import {
  PreviewFetchError,
  type PreviewJob,
  type PreviewJobStore,
  type PreviewParser,
  type WebFetcher,
} from './capture-preview-ports';

const retryDelays = [60000, 300000, 1800000];
export class CapturePreviewService {
  constructor(
    private readonly store: PreviewJobStore,
    private readonly fetcher: WebFetcher,
    private readonly parser: PreviewParser,
    private readonly clock: () => Date = () => new Date(),
  ) {}
  async runBatch(owner: string, signal: AbortSignal): Promise<void> {
    if (signal.aborted) return;
    const jobs = await this.store.claimPreviewJobs(owner, this.clock(), 5);
    // Wait for every in-flight operation even if one persistence call fails.
    const results = await Promise.allSettled(jobs.map(job => this.process(job, signal)));
    const failed = results.find(result => result.status === 'rejected');
    if (failed?.status === 'rejected') throw failed.reason;
  }
  private async process(job: PreviewJob, signal: AbortSignal): Promise<void> {
    if (signal.aborted) return;
    let fetched: { html: string; url: string };
    try {
      fetched = await this.fetcher.fetchHtml(job.sourceUrl, signal);
    } catch (error) {
      if (signal.aborted) return;
      const code = error instanceof PreviewFetchError ? error.code : 'network_error';
      const now = this.clock();
      const delay = ['network_error', 'http_5xx'].includes(code) ? retryDelays[job.attempts - 1] : undefined;
      await this.store.failPreview(job, code, delay === undefined ? null : new Date(now.getTime() + delay), now);
      return;
    }
    if (signal.aborted) return;
    let preview: Awaited<ReturnType<PreviewParser['parse']>>;
    try {
      preview = await this.parser.parse(fetched.html, fetched.url);
    } catch {
      if (!signal.aborted) await this.store.failPreview(job, 'parse_error', null, this.clock());
      return;
    }
    if (!signal.aborted) await this.store.completePreview(job, preview, this.clock());
  }
}
