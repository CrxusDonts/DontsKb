import { type BackendComponents, backendData, type createBackendClient } from '@dontskb/api-client';

export type ExecutionSettings = BackendComponents['schemas']['AgentExecutionSettings'];
export type ExecutionValues = BackendComponents['schemas']['AgentExecutionSettingsValues'];
export type ExecutionMutation = BackendComponents['schemas']['AgentExecutionSettingsMutation'];
export function createExecutionSettingsApi(client: ReturnType<typeof createBackendClient>) {
  return {
    async get() {
      return backendData(await client.GET('/api/v1/agent/execution-settings'));
    },
    async put(body: ExecutionMutation) {
      return backendData(await client.PUT('/api/v1/agent/execution-settings', { body }));
    },
  };
}
export type ExecutionSettingsApi = ReturnType<typeof createExecutionSettingsApi>;
