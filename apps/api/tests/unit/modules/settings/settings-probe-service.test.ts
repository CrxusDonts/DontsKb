import type { ActorContext } from '@dontskb/shared';
import { describe, expect, it, vi } from 'vitest';
import { SettingsProbeService } from '../../../../src/modules/settings/application/settings-probe-service';
import { SettingsService, type SettingsStore } from '../../../../src/modules/settings/application/settings-service';
import { CredentialCipher } from '../../../../src/modules/settings/infrastructure/credential-cipher';
import type { safeProviderFetch } from '../../../../src/modules/settings/infrastructure/safe-provider-fetch';
const actor = { workspaceId: 'workspace', userId: 'owner' } as ActorContext;
const store: SettingsStore = { read: async () => null, write: async () => new Date() };
function setup(fetcher: typeof safeProviderFetch) {
  const settings = new SettingsService(store, new CredentialCipher(Buffer.alloc(32, 9).toString('hex')), { DEEPSEEK_API_KEY: 'provider-secret', LANGFUSE_PUBLIC_KEY: 'public-key', LANGFUSE_SECRET_KEY: 'secret-key' });
  return new SettingsProbeService(settings, fetcher);
}
function sse(events: object[]) { return new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } }); }
describe('explicit settings diagnostics', () => {
  it('catalog returns only model identifiers and does not claim compatibility', async () => {
    const fetcher = vi.fn<typeof safeProviderFetch>().mockResolvedValue(new Response(JSON.stringify({ data: [{ id: 'model-one', token: 'unsafe-provider-value' }] })));
    const result = await setup(fetcher).catalog(actor, 'deepseek');
    expect(result).toEqual({ models: [{ id: 'model-one' }], compatibilityVerified: false });
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[0]![0]).toBe('https://api.deepseek.com/models');
  });
  it('requires successful SSE text and a completed matching tool call', async () => {
    const fetcher = vi.fn<typeof safeProviderFetch>()
      .mockResolvedValueOnce(sse([{ type: 'response.output_text.delta', delta: 'OK' }, { type: 'response.completed', response: { output: [] } }]))
      .mockResolvedValueOnce(sse([{ type: 'response.completed', response: { output: [{ type: 'function_call', name: 'diagnostic_ping' }] } }]));
    const result = await setup(fetcher).testModel(actor, 'deepseek', 'deepseek-v4-flash-vision-exp');
    expect(result).toMatchObject({ streamingText: true, toolCalling: true });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetcher.mock.calls[1]![1]!.body as string).tool_choice).toBe('auto');
  });
  it('does not accept a text answer as a successful automatic tool diagnostic', async () => {
    const fetcher = vi.fn<typeof safeProviderFetch>()
      .mockResolvedValueOnce(sse([{ type: 'response.output_text.delta', delta: 'OK' }, { type: 'response.completed', response: { output: [] } }]))
      .mockResolvedValueOnce(sse([{ type: 'response.completed', response: { output: [{ type: 'message' }] } }]));
    await expect(setup(fetcher).testModel(actor, 'deepseek', 'deepseek-v4-flash-vision-exp')).rejects.toThrow('compatibility test failed');
  });
  it('does not mark plain JSON or failed SSE streams as compatible or expose response contents', async () => {
    const fetcher = vi.fn<typeof safeProviderFetch>().mockResolvedValue(sse([{ type: 'response.failed', error: { message: 'provider-secret' } }]));
    await expect(setup(fetcher).testModel(actor, 'deepseek', 'deepseek-v4-flash-vision-exp')).rejects.toThrow('compatibility test failed');
    expect(fetcher).toHaveBeenCalledOnce();
  });
  it('sends only diagnostic metadata to Langfuse and checks multi-status errors', async () => {
    const fetcher = vi.fn<typeof safeProviderFetch>().mockResolvedValue(new Response(JSON.stringify({ errors: [], successes: [{ id: 'ok' }] }), { status: 207 }));
    expect(await setup(fetcher).testLangfuse(actor)).toMatchObject({ accepted: true });
    const payload = JSON.parse(fetcher.mock.calls[0]![1]!.body as string);
    expect(payload.batch[0].body).toMatchObject({ name: 'dontskb-settings-diagnostic', metadata: { diagnostic: true }, public: false });
    expect(payload.batch[0].body).not.toHaveProperty('input');
    fetcher.mockResolvedValueOnce(new Response(JSON.stringify({ errors: [{ message: 'secret-key' }] }), { status: 207 }));
    await expect(setup(fetcher).testLangfuse(actor)).rejects.toThrow('diagnostic export failed');
  });
});
