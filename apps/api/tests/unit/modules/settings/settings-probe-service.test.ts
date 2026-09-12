import type { ActorContext } from '@dontskb/shared';
import { describe, expect, it, vi } from 'vitest';
import {
  SettingsProbeService,
  type LangfuseDiagnostic,
} from '../../../../src/modules/settings/application/settings-probe-service';
import { SettingsService, type SettingsStore } from '../../../../src/modules/settings/application/settings-service';
import { CredentialCipher } from '../../../../src/modules/settings/infrastructure/credential-cipher';
import type { safeProviderFetch } from '../../../../src/modules/settings/infrastructure/safe-provider-fetch';
const actor = { workspaceId: 'workspace', userId: 'owner' } as ActorContext;
const store: SettingsStore = { read: async () => null, write: async () => new Date() };
function setup(
  fetcher: typeof safeProviderFetch,
  diagnostic: LangfuseDiagnostic = vi.fn<LangfuseDiagnostic>().mockResolvedValue({ traceId: 'a'.repeat(32) }),
) {
  const settings = new SettingsService(store, new CredentialCipher(Buffer.alloc(32, 9).toString('hex')), {
    DEEPSEEK_API_KEY: 'provider-secret',
    LANGFUSE_PUBLIC_KEY: 'public-key',
    LANGFUSE_SECRET_KEY: 'secret-key',
  });
  return new SettingsProbeService(settings, fetcher, diagnostic);
}
function sse(events: object[]) {
  return new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''), {
    headers: { 'content-type': 'text/event-stream' },
  });
}
describe('explicit settings diagnostics', () => {
  it('catalog returns only model identifiers and does not claim compatibility', async () => {
    const fetcher = vi
      .fn<typeof safeProviderFetch>()
      .mockResolvedValue(new Response(JSON.stringify({ data: [{ id: 'model-one', token: 'unsafe-provider-value' }] })));
    const result = await setup(fetcher).catalog(actor, 'deepseek');
    expect(result).toEqual({ models: [{ id: 'model-one' }], compatibilityVerified: false });
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[0]![0]).toBe('https://api.deepseek.com/models');
  });
  it('requires successful SSE text and a completed matching tool call', async () => {
    const fetcher = vi
      .fn<typeof safeProviderFetch>()
      .mockResolvedValueOnce(
        sse([
          { type: 'response.output_text.delta', delta: 'OK' },
          { type: 'response.completed', response: { output: [] } },
        ]),
      )
      .mockResolvedValueOnce(
        sse([
          { type: 'response.completed', response: { output: [{ type: 'function_call', name: 'diagnostic_ping' }] } },
        ]),
      );
    const result = await setup(fetcher).testModel(actor, 'deepseek', 'deepseek-v4-flash-vision-exp');
    expect(result).toMatchObject({ streamingText: true, toolCalling: true });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetcher.mock.calls[1]![1]!.body as string).tool_choice).toBe('auto');
  });
  it('does not accept a text answer as a successful automatic tool diagnostic', async () => {
    const fetcher = vi
      .fn<typeof safeProviderFetch>()
      .mockResolvedValueOnce(
        sse([
          { type: 'response.output_text.delta', delta: 'OK' },
          { type: 'response.completed', response: { output: [] } },
        ]),
      )
      .mockResolvedValueOnce(sse([{ type: 'response.completed', response: { output: [{ type: 'message' }] } }]));
    await expect(setup(fetcher).testModel(actor, 'deepseek', 'deepseek-v4-flash-vision-exp')).rejects.toThrow(
      'compatibility test failed',
    );
  });
  it('does not mark plain JSON or failed SSE streams as compatible or expose response contents', async () => {
    const fetcher = vi
      .fn<typeof safeProviderFetch>()
      .mockResolvedValue(sse([{ type: 'response.failed', error: { message: 'provider-secret' } }]));
    await expect(setup(fetcher).testModel(actor, 'deepseek', 'deepseek-v4-flash-vision-exp')).rejects.toThrow(
      'compatibility test failed',
    );
    expect(fetcher).toHaveBeenCalledOnce();
  });
  it('hands configured credentials to the exporter diagnostic and returns its trace ID without using provider fetch', async () => {
    const fetcher = vi.fn<typeof safeProviderFetch>();
    const diagnostic = vi.fn<LangfuseDiagnostic>().mockResolvedValue({ traceId: 'a'.repeat(32) });
    expect(await setup(fetcher, diagnostic).testLangfuse(actor)).toMatchObject({
      accepted: true,
      traceId: 'a'.repeat(32),
      checkedAt: expect.any(String),
    });
    expect(diagnostic).toHaveBeenCalledWith(
      expect.objectContaining({
        publicKey: 'public-key',
        secretKey: 'secret-key',
        baseUrl: 'https://cloud.langfuse.com',
      }),
    );
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('never exposes raw exporter failures', async () => {
    const diagnostic = vi.fn<LangfuseDiagnostic>().mockRejectedValue(new Error('secret-key'));
    await expect(setup(vi.fn(), diagnostic).testLangfuse(actor)).rejects.toThrow(/^Langfuse diagnostic export failed$/);
  });
});
