import { type BackendComponents, backendData, type createBackendClient } from '@dontskb/api-client';

export type ModelSettingsView = BackendComponents['schemas']['AgentModelSettings'];
export type ModelSettingsMutation = BackendComponents['schemas']['AgentModelSettingsMutation'];
export interface ModelSettingsApi {
  get(signal?: AbortSignal): Promise<ModelSettingsView>;
  save(input: ModelSettingsMutation): Promise<ModelSettingsView>;
}
export function createModelSettingsApi(client: ReturnType<typeof createBackendClient>): ModelSettingsApi {
  return {
    async get(signal) {
      return backendData(await client.GET('/api/v1/agent/model-settings', { signal: signal ?? null }));
    },
    async save(body) {
      return backendData(await client.PUT('/api/v1/agent/model-settings', { body }));
    },
  };
}
