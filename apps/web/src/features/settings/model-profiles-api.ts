import { type BackendComponents, backendData, type createBackendClient } from '@dontskb/api-client';

type Schemas = BackendComponents['schemas'];
export type AgentModelProvider = Schemas['AgentModelProvider'];
export type AgentModelProviderMutation = Schemas['AgentModelProviderMutation'];
export type AgentModelProviderCatalog = Schemas['AgentModelProviderCatalog'];
export type ModelProfile = Schemas['AgentModelProfile'];
export type ModelExecutionOptions = ModelProfile['options'];
export type ModelCatalog = Schemas['AgentModelCatalog'];
export type ModelProfileMutation = Schemas['AgentModelProfileMutation'];
export type ModelSelection = Schemas['AgentModelSelection'];
export type ModelDefaultMutation = Schemas['AgentModelDefaultMutation'];
export type ModelArchiveMutation = Schemas['AgentModelArchiveMutation'];
export interface ModelProfilesApi {
  listProviders(signal?: AbortSignal): Promise<AgentModelProviderCatalog>;
  createProvider(input: AgentModelProviderMutation): Promise<AgentModelProvider>;
  updateProvider(id: string, input: AgentModelProviderMutation): Promise<AgentModelProvider>;
  archiveProvider(id: string, input: ModelArchiveMutation): Promise<AgentModelProvider>;
  list(cursor?: string, signal?: AbortSignal): Promise<ModelCatalog>;
  create(input: ModelProfileMutation): Promise<ModelProfile>;
  update(id: string, input: ModelProfileMutation): Promise<ModelProfile>;
  selectDefault(input: ModelDefaultMutation): Promise<Schemas['AgentModelCatalogHead']>;
  archive(id: string, input: ModelArchiveMutation): Promise<ModelProfile>;
}
export function createModelProfilesApi(client: ReturnType<typeof createBackendClient>): ModelProfilesApi {
  return {
    async listProviders(signal) {
      return backendData(await client.GET('/api/v1/agent/model-providers', { signal: signal ?? null }));
    },
    async createProvider(body) {
      return backendData(await client.POST('/api/v1/agent/model-providers', { body }));
    },
    async updateProvider(providerId, body) {
      return backendData(
        await client.PUT('/api/v1/agent/model-providers/{providerId}', { params: { path: { providerId } }, body }),
      );
    },
    async archiveProvider(providerId, body) {
      return backendData(
        await client.POST('/api/v1/agent/model-providers/{providerId}/archive', {
          params: { path: { providerId } },
          body,
        }),
      );
    },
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
