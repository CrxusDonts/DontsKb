import {
  type BackendComponents,
  backendData,
  type createBackendClient,
} from '@dontskb/api-client';

export const agentSkillsQueryKey = ['personal-agent', 'skills'] as const;

export type AgentSkillSummary = BackendComponents['schemas']['AgentSkillSummary'];
export type AgentSkillDetail = BackendComponents['schemas']['AgentSkillDetail'];
export type AgentSkillFile = BackendComponents['schemas']['AgentSkillFile'];
export type AgentSkillFileSummary = BackendComponents['schemas']['AgentSkillFileSummary'];
export type AgentSkillFileInput = BackendComponents['schemas']['AgentSkillFileInput'];
export type AgentSkillSourceKind = AgentSkillSummary['sourceKind'];
export type AgentSkillUrlCandidate = BackendComponents['schemas']['AgentSkillUrlCandidate'];
export type AgentSkillUrlInspection = BackendComponents['schemas']['AgentSkillUrlInspection'];
export type CreateAgentSkillRequest = BackendComponents['schemas']['CreateAgentSkillRequest'];
export type UpdateAgentSkillRequest = BackendComponents['schemas']['UpdateAgentSkillRequest'];

export function createAgentSkillsApi(
  client: ReturnType<typeof createBackendClient>,
  transport: typeof fetch,
  origin: string,
) {
  return {
    async list(params?: { enabled?: boolean; q?: string }, signal?: AbortSignal): Promise<AgentSkillSummary[]> {
      const query: { enabled?: boolean; q?: string } = {};
      if (params?.enabled !== undefined) query.enabled = params.enabled;
      if (params?.q?.trim()) query.q = params.q.trim();
      return backendData(
        await client.GET('/api/v1/agent/skills', {
          params: Object.keys(query).length ? { query } : {},
          signal: signal ?? null,
        }),
      );
    },

    async get(id: string, signal?: AbortSignal): Promise<AgentSkillDetail> {
      return backendData(
        await client.GET('/api/v1/agent/skills/{id}', {
          params: { path: { id } },
          signal: signal ?? null,
        }),
      );
    },

    async getFile(skillId: string, path: string, signal?: AbortSignal): Promise<AgentSkillFile> {
      return backendData(
        await client.GET('/api/v1/agent/skills/{id}/files', {
          params: { path: { id: skillId }, query: { path } },
          signal: signal ?? null,
        }),
      );
    },

    async create(body: CreateAgentSkillRequest, signal?: AbortSignal): Promise<AgentSkillDetail> {
      return backendData(
        await client.POST('/api/v1/agent/skills', {
          body,
          signal: signal ?? null,
        }),
      );
    },

    async update(skillId: string, payload: UpdateAgentSkillRequest, signal?: AbortSignal): Promise<AgentSkillDetail> {
      const body: UpdateAgentSkillRequest = {
        baseRevision: payload.baseRevision,
        skillMd: payload.skillMd,
        ...(payload.enabled !== undefined ? { enabled: payload.enabled } : {}),
        ...(payload.fileUpserts && payload.fileUpserts.length > 0 ? { fileUpserts: payload.fileUpserts } : {}),
        ...(payload.fileDeletes && payload.fileDeletes.length > 0 ? { fileDeletes: payload.fileDeletes } : {}),
      };
      return backendData(
        await client.PUT('/api/v1/agent/skills/{id}', {
          params: { path: { id: skillId } },
          body,
          signal: signal ?? null,
        }),
      );
    },

    async setEnabled(id: string, enabled: boolean): Promise<AgentSkillSummary> {
      return backendData(
        await client.PATCH('/api/v1/agent/skills/{id}/enabled', {
          params: { path: { id } },
          body: { enabled },
        }),
      );
    },

    async remove(id: string): Promise<void> {
      backendData(
        await client.DELETE('/api/v1/agent/skills/{id}', {
          params: { path: { id } },
        }),
      );
    },

    async inspectUrl(url: string, signal?: AbortSignal): Promise<AgentSkillUrlInspection> {
      return backendData(
        await client.POST('/api/v1/agent/skills/inspect-url', {
          body: { url },
          signal: signal ?? null,
        }),
      );
    },

    async importUrl(url: string, skillPath?: string, signal?: AbortSignal): Promise<AgentSkillDetail> {
      const body = skillPath === undefined ? { url } : { url, skillPath };
      return backendData(
        await client.POST('/api/v1/agent/skills/import-url', {
          body,
          signal: signal ?? null,
        }),
      );
    },

    async importFile(file: File, signal?: AbortSignal): Promise<AgentSkillDetail> {
      const formData = new FormData();
      formData.append('file', file, file.name);
      const url = new URL('/api/v1/agent/skills/import', origin);
      const response = await transport(url, {
        method: 'POST',
        body: formData,
        signal: signal ?? null,
      });
      let body: unknown = null;
      try {
        body = await response.json();
      } catch {
        body = null;
      }
      return backendData<BackendComponents['schemas']['AgentSkillDetailResponse']>({
        ...(response.ok ? { data: body as BackendComponents['schemas']['AgentSkillDetailResponse'] } : { error: body }),
        response,
      });
    },
  };
}

export type AgentSkillsApi = ReturnType<typeof createAgentSkillsApi>;
