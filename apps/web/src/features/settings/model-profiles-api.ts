import { type BackendComponents, backendData, type createBackendClient } from '@dontskb/api-client';

type Schemas = BackendComponents['schemas'];
export type ModelProfile = Schemas['AgentModelProfile'];
export type ModelCatalog = Schemas['AgentModelCatalog'];
export type ModelProfileMutation = Schemas['AgentModelProfileMutation'];
export type ModelSelection = Schemas['AgentModelSelection'];
export type ModelDefaultMutation = Schemas['AgentModelDefaultMutation'];
export type ModelArchiveMutation = Schemas['AgentModelArchiveMutation'];
export interface ModelProfilesApi {
  list(cursor?: string, signal?: AbortSignal): Promise<ModelCatalog>;
  create(input: ModelProfileMutation): Promise<ModelProfile>;
  update(id: string, input: ModelProfileMutation): Promise<ModelProfile>;
  selectDefault(input: ModelDefaultMutation): Promise<Schemas['AgentModelCatalogHead']>;
  archive(id: string, input: ModelArchiveMutation): Promise<ModelProfile>;
}
export function createModelProfilesApi(client: ReturnType<typeof createBackendClient>): ModelProfilesApi {
  return {
    async list(cursor, signal) {
      return backendData(
        await client.GET('/api/v1/agent/model-profiles', {
          params: { query: { ...(cursor ? { cursor } : {}), limit: 20 } },
          signal: signal ?? null,
        }),
      );
    },
    async create(body) {
      return backendData(await client.POST('/api/v1/agent/model-profiles', { body }));
    },
    async update(profileId, body) {
      return backendData(
        await client.PUT('/api/v1/agent/model-profiles/{profileId}', { params: { path: { profileId } }, body }),
      );
    },
    async selectDefault(body) {
      return backendData(await client.PUT('/api/v1/agent/model-profiles/default', { body }));
    },
    async archive(profileId, body) {
      return backendData(
        await client.POST('/api/v1/agent/model-profiles/{profileId}/archive', {
          params: { path: { profileId } },
          body,
        }),
      );
    },
  };
}
