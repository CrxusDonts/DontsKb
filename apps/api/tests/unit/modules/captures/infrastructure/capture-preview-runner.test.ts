import { randomUUID } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import type {
  PreviewJob,
  PreviewJobStore,
} from '../../../../../src/modules/captures/application/capture-preview-ports';
import { CapturePreviewService } from '../../../../../src/modules/captures/application/capture-preview-service';
import { CapturePreviewRunner } from '../../../../../src/modules/captures/infrastructure/capture-preview-runner';
import { PreviewFetchError } from '../../../../../src/modules/captures/infrastructure/safe-web-fetcher';

const start = new Date('2026-09-13T00:00:00Z');
const preview = {
  title: 'Preview',
  description: null,
  siteName: null,
  imageUrl: null,
  canonicalUrl: 'https://example.com',
};
function setup(attempts = 1) {
  const job: PreviewJob = {
    captureId: randomUUID(),
    workspaceId: randomUUID(),
    sourceRevision: 1,
    sourceUrl: 'https://example.com',
    leaseOwner: randomUUID(),
    leaseExpiresAt: new Date(start.getTime() + 60000),
    attempts,
  };
  const store: PreviewJobStore = {
    claimPreviewJobs: vi.fn(async () => [job]),
    completePreview: vi.fn(async () => true),
    failPreview: vi.fn(async () => true),
  };
  const fetcher = { fetchHtml: vi.fn(async () => ({ html: '<title>Preview</title>', url: job.sourceUrl })) };
  const parser = { parse: vi.fn(async () => preview) };
  const service = new CapturePreviewService(store, fetcher, parser, () => start);
  return { store, job, fetcher, parser, service };
}
afterEach(() => vi.useRealTimers());
it('stores parsed preview at the fetched final URL under the claimed lease', async () => {
  const { store, job, fetcher, parser, service } = setup();
  fetcher.fetchHtml.mockResolvedValue({ html: 'markup', url: 'https://example.com/final' });
  await service.runBatch(job.leaseOwner, new AbortController().signal);
  expect(store.claimPreviewJobs).toHaveBeenCalledWith(job.leaseOwner, start, 5);
  expect(parser.parse).toHaveBeenCalledWith('markup', 'https://example.com/final');
  expect(store.completePreview).toHaveBeenCalledWith(job, preview, start);
});
it.each([
  [1, 60000],
  [2, 300000],
  [3, 1800000],
  [4, null],
])('schedules attempt %s with bounded backoff', async (attempt, delay) => {
  const { store, job, fetcher, service } = setup(attempt!);
  fetcher.fetchHtml.mockRejectedValue(new PreviewFetchError('network_error'));
  await service.runBatch(job.leaseOwner, new AbortController().signal);
  expect(store.failPreview).toHaveBeenCalledWith(
    job,
    'network_error',
    delay === null ? null : new Date(start.getTime() + delay!),
    start,
  );
});
it.each(['blocked_target', 'http_4xx', 'non_html', 'too_large', 'too_many_redirects'] as const)(
  'does not retry %s',
  async code => {
    const { store, job, fetcher, service } = setup();
    fetcher.fetchHtml.mockRejectedValue(new PreviewFetchError(code));
    await service.runBatch(job.leaseOwner, new AbortController().signal);
    expect(store.failPreview).toHaveBeenCalledWith(job, code, null, start);
  },
);
it('retries server errors and makes parser failures terminal', async () => {
  const { store, job, fetcher, parser, service } = setup();
  fetcher.fetchHtml.mockRejectedValueOnce(new PreviewFetchError('http_5xx'));
  await service.runBatch(job.leaseOwner, new AbortController().signal);
  expect(store.failPreview).toHaveBeenLastCalledWith(job, 'http_5xx', new Date(start.getTime() + 60000), start);
  parser.parse.mockRejectedValue(new Error('untrusted content'));
  await service.runBatch(job.leaseOwner, new AbortController().signal);
  expect(store.failPreview).toHaveBeenLastCalledWith(job, 'parse_error', null, start);
});
it('leaves interrupted work leased for recovery rather than marking a false failure', async () => {
  const { store, job, fetcher, service } = setup();
  const controller = new AbortController();
  fetcher.fetchHtml.mockImplementation(async () => {
    controller.abort();
    throw controller.signal.reason;
  });
  await service.runBatch(job.leaseOwner, controller.signal);
  expect(store.completePreview).not.toHaveBeenCalled();
  expect(store.failPreview).not.toHaveBeenCalled();
});
it('starts on bootstrap, avoids overlapping batches and aborts then waits on shutdown', async () => {
  vi.useFakeTimers();
  let active = 0;
  let max = 0;
  let observed: AbortSignal | undefined;
  const service = {
    runBatch: vi.fn(async (_owner: string, signal: AbortSignal) => {
      active++;
      max = Math.max(max, active);
      observed = signal;
      await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
      active--;
    }),
  };
  const runner = new CapturePreviewRunner(service);
  runner.onApplicationBootstrap();
  await vi.advanceTimersByTimeAsync(5000);
  expect(service.runBatch).toHaveBeenCalledTimes(1);
  expect(max).toBe(1);
  await runner.onModuleDestroy();
  expect(observed?.aborted).toBe(true);
  expect(active).toBe(0);
  await vi.advanceTimersByTimeAsync(60000);
  expect(service.runBatch).toHaveBeenCalledTimes(1);
});
it('continues polling after store failure without logging untrusted error messages', async () => {
  vi.useFakeTimers();
  const service = { runBatch: vi.fn().mockRejectedValueOnce(new Error('secret URL')).mockResolvedValue(undefined) };
  const logger = { warn: vi.fn() };
  const runner = new CapturePreviewRunner(service, logger);
  runner.onApplicationBootstrap();
  await vi.advanceTimersByTimeAsync(1100);
  await runner.onModuleDestroy();
  expect(service.runBatch.mock.calls.length).toBeGreaterThanOrEqual(2);
  expect(logger.warn).toHaveBeenCalledWith({ code: 'capture_preview_runner_failed' });
});
