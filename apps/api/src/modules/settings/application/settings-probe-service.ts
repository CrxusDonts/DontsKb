import type { SettingsInput } from '../domain/settings';
import type { ActorContext } from '@dontskb/shared';
import { InvalidSettingsError, type SettingsService } from './settings-service';

export type ProviderFetch = (input: string | URL, init?: RequestInit) => Promise<Response>;

export type LangfuseDiagnostic = (config: SettingsInput['langfuse']) => Promise<{ traceId: string }>;

export class SettingsProbeService {
  constructor(
    private readonly settings: SettingsService,
    private readonly fetcher: ProviderFetch,
    private readonly diagnoseLangfuse: LangfuseDiagnostic,
  ) {}
  private async connection(actor: ActorContext, id: string) {
    const config = await this.settings.getRuntime(actor.workspaceId);
    const connection = config.connections.find(c => c.id === id);
    if (!connection || !connection.apiKey) throw new InvalidSettingsError('Connection requires a configured API key');
    return connection;
  }
  private async boundedText(response: Response) {
    const reader = response.body?.getReader();
    if (!reader) throw new InvalidSettingsError('Provider returned no response');
    const decoder = new TextDecoder();
    let text = '';
    let bytes = 0;
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        bytes += chunk.value.byteLength;
        if (bytes > 2_000_000) throw new InvalidSettingsError('Provider response exceeded the diagnostic limit');
        text += decoder.decode(chunk.value, { stream: true });
      }
      return text + decoder.decode();
    } finally {
      await reader.cancel().catch(() => undefined);
    }
  }
  async catalog(actor: ActorContext, id: string) {
    const connection = await this.connection(actor, id);
    try {
      const response = await this.fetcher(`${connection.baseUrl.replace(/\/$/, '')}/models`, {
        headers: { Authorization: `Bearer ${connection.apiKey}` },
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error();
      }
      const payload: unknown = JSON.parse(await this.boundedText(response));
      if (!payload || typeof payload !== 'object' || !('data' in payload) || !Array.isArray(payload.data))
        throw new Error();
      const models = payload.data
        .slice(0, 1000)
        .flatMap((item: unknown) =>
          item && typeof item === 'object' && 'id' in item && typeof item.id === 'string' && item.id.length <= 200
            ? [{ id: item.id }]
            : [],
        );
      return { models, compatibilityVerified: false as const };
    } catch {
      throw new InvalidSettingsError('Model catalog request failed; check endpoint and credentials');
    }
  }
  async testModel(actor: ActorContext, connectionId: string, modelId: string) {
    const connection = await this.connection(actor, connectionId);
    if (!connection.models.some(m => m.id === modelId))
      throw new InvalidSettingsError('Model is not configured on this connection');
    try {
      const call = async (tool: boolean) => {
        const response = await this.fetcher(`${connection.baseUrl.replace(/\/$/, '')}/responses`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${connection.apiKey}`,
            'Content-Type': 'application/json',
            Accept: 'text/event-stream',
          },
          signal: AbortSignal.timeout(30_000),
          body: JSON.stringify({
            model: modelId,
            input: tool ? 'Call the diagnostic_ping tool with value ok.' : 'Reply with only OK.',
            max_output_tokens: 256,
            stream: true,
            store: false,
            ...(tool
              ? {
                  tools: [
                    {
                      type: 'function',
                      name: 'diagnostic_ping',
                      description: 'Harmless compatibility diagnostic.',
                      parameters: {
                        type: 'object',
                        properties: { value: { type: 'string' } },
                        required: ['value'],
                        additionalProperties: false,
                      },
                      strict: true,
                    },
                  ],
                  tool_choice: 'auto',
                }
              : {}),
          }),
        });
        if (!response.ok || !response.headers.get('content-type')?.includes('text/event-stream')) {
          await response.body?.cancel();
          throw new Error();
        }
        const text = await this.boundedText(response);
        const events: Record<string, unknown>[] = text.split(/\r?\n/).flatMap(line => {
          if (!line.startsWith('data:')) return [];
          const payload = line.slice(5).trim();
          if (payload === '[DONE]') return [];
          const parsed: unknown = JSON.parse(payload);
          return parsed && typeof parsed === 'object' ? [parsed as Record<string, unknown>] : [];
        });
        if (events.some(event => event.type === 'error' || event.type === 'response.failed')) throw new Error();
        const completed = events.find(event => event.type === 'response.completed');
        if (!completed) throw new Error();
        if (tool) {
          const response = completed.response as { output?: Array<{ type?: string; name?: string }> } | undefined;
          if (!response?.output?.some(item => item.type === 'function_call' && item.name === 'diagnostic_ping'))
            throw new Error();
        } else if (
          !events.some(
            event =>
              event.type === 'response.output_text.delta' && typeof event.delta === 'string' && event.delta.length > 0,
          )
        )
          throw new Error();
      };
      await call(false);
      await call(true);
      return { streamingText: true, toolCalling: true, checkedAt: new Date().toISOString() };
    } catch {
      throw new InvalidSettingsError('Responses streaming or tool compatibility test failed');
    }
  }
  async testLangfuse(actor: ActorContext) {
    const config = (await this.settings.getRuntime(actor.workspaceId)).langfuse;
    if (!config.publicKey || !config.secretKey) throw new InvalidSettingsError('Langfuse requires both keys');
    try {
      const { traceId } = await this.diagnoseLangfuse(config);
      // Local exporter submission only; best-effort shutdown cannot prove cloud visibility.
      return { accepted: true, traceId, checkedAt: new Date().toISOString() };
    } catch {
      throw new InvalidSettingsError('Langfuse diagnostic export failed');
    }
  }
}
