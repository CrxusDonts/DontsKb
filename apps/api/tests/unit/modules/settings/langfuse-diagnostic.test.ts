import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLangfuseAgentObserver } from '../../../../src/modules/agent/infrastructure/langfuse-agent-observer';
import { diagnoseLangfuse } from '../../../../src/modules/settings/infrastructure/langfuse-diagnostic';
vi.mock('../../../../src/modules/agent/infrastructure/langfuse-agent-observer', () => ({
  createLangfuseAgentObserver: vi.fn(),
}));
afterEach(() => vi.unstubAllEnvs());
describe('runtime exporter diagnostic', () => {
  it('ends a synthetic child before its root and flushes with the deployment configuration', async () => {
    vi.stubEnv('APP_RELEASE', 'release-sha');
    vi.stubEnv('AGENT_ENVIRONMENT', 'diagnostic-test');
    const events: string[] = [];
    const begin = vi.fn(input => ({
      traceId: input.traceId,
      spanId: input.spanId ?? 'b'.repeat(16),
      end: () => events.push(input.name),
    }));
    const shutdown = vi.fn(async () => {
      events.push('shutdown');
    });
    vi.mocked(createLangfuseAgentObserver).mockReturnValue({ begin, shutdown });
    const result = await diagnoseLangfuse({
      enabled: false,
      captureContent: true,
      baseUrl: 'https://jp.cloud.langfuse.com',
      publicKey: 'public',
      secretKey: 'private',
    });
    expect(createLangfuseAgentObserver).toHaveBeenCalledWith({
      enabled: true,
      captureContent: false,
      region: 'jp',
      publicKey: 'public',
      secretKey: 'private',
      environment: 'diagnostic-test',
      release: 'release-sha',
    });
    expect(result.traceId).toMatch(/^[a-f0-9]{32}$/);
    expect(begin).toHaveBeenCalledTimes(2);
    const root = begin.mock.calls[0]![0];
    expect(begin.mock.calls[1]![0]).toMatchObject({
      traceId: result.traceId,
      parentSpanId: root.spanId,
      sessionId: root.sessionId,
    });
    expect(root).not.toHaveProperty('input');
    expect(events).toEqual(['diagnostic_export', 'dontskb-settings-diagnostic', 'shutdown']);
  });
});
