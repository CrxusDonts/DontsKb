import { type BackendComponents, backendData, type createBackendClient } from '@dontskb/api-client';

type Schemas = BackendComponents['schemas'];
export type ToolServiceProvider = 'tavily' | 'e2b' | 'outbound_proxy';
export type ToolServiceSettings = Schemas['AgentToolServiceSettings'];
export type ToolServiceSettingsMutation = Schemas['AgentToolServiceSettingsMutation'];
export interface ToolServiceSettingsApi {
  get(provider: ToolServiceProvider, signal?: AbortSignal): Promise<ToolServiceSettings>;
  put(provider: ToolServiceProvider, body: ToolServiceSettingsMutation): Promise<ToolServiceSettings>;
}
export function createToolServiceSettingsApi(client: ReturnType<typeof createBackendClient>): ToolServiceSettingsApi {
  return {
    async get(provider, signal) {
      return backendData(
        await client.GET('/api/v1/agent/service-settings/{provider}', {
          params: { path: { provider } },
          signal: signal ?? null,
        }),
      );
    },
    async put(provider, body) {
      return backendData(
        await client.PUT('/api/v1/agent/service-settings/{provider}', {
          params: { path: { provider } },
          body,
        }),
      );
    },
  };
}
