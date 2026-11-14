import { type BackendComponents, backendData, createBackendClient } from '@dontskb/api-client';
import { parseTaskEvents, TaskResyncRequired } from './runtime/task-stream';

export type AgentModels = BackendComponents['schemas']['AgentModel'][];
export function createPersonalAgentApi(
  client: ReturnType<typeof createBackendClient>,
  transport: typeof fetch,
  origin: string,
) {
  return {
    async executionItems(id: string, cursor?: string, signal?: AbortSignal) {
      return backendData(
        await client.GET('/api/v1/agent/tasks/{id}/execution-items', {
          params: { path: { id }, query: { ...(cursor ? { cursor } : {}) } },
          signal: signal ?? null,
        }),
      );
    },
    async executionItem(id: string, itemId: string, signal?: AbortSignal) {
      return backendData(
        await client.GET('/api/v1/agent/tasks/{id}/execution-items/{itemId}', {
          params: { path: { id, itemId } },
          signal: signal ?? null,
        }),
      );
    },
    async models(signal?: AbortSignal) {
      return backendData(await client.GET('/api/v1/agent/models', { signal: signal ?? null }));
    },
    async list(signal?: AbortSignal) {
      return backendData(await client.GET('/api/v1/agent/conversations', { signal: signal ?? null }));
    },
    async create(operationId: string) {
      return backendData(await client.POST('/api/v1/agent/conversations', { body: { operationId } }));
    },
    async snapshot(id: string, signal?: AbortSignal) {
      return backendData(
        await client.GET('/api/v1/agent/conversations/{id}/snapshot', {
          params: { path: { id } },
          signal: signal ?? null,
        }),
      );
    },
    async submit(
      id: string,
      operationId: string,
      goal: string,
      contextDocumentIds: string[] = [],
      contextCaptureIds: string[] = [],
      executionInputs?: BackendComponents['schemas']['AgentExecutionInputs'],
    ) {
      return backendData(
        await client.POST('/api/v1/agent/conversations/{id}/tasks', {
          params: { path: { id } },
          // OpenAPI defaults are generated as required, but kind is optional on the wire.
          body: {
            operationId,
            goal,
            contextDocumentIds,
            contextCaptureIds,
            ...(executionInputs ? { executionInputs } : {}),
          } as BackendComponents['schemas']['AgentCreateTask'],
        }),
      );
    },
    async reconcile(id: string, operationId: string, digest: string) {
      return backendData(
        await client.POST('/api/v1/agent/proposals/{id}/reconcile', {
          params: { path: { id } },
          body: { operationId, digest },
        }),
      );
    },
    async profiles() {
      return backendData(await client.GET('/api/v1/agent/connection-profiles'));
    },
    async connections() {
      return backendData(await client.GET('/api/v1/agent/connections'));
    },
    async createConnection(operationId: string, name: string, profile: string, credential?: string) {
      return backendData(
        await client.POST('/api/v1/agent/connections', {
          body: { operationId, name, profile, ...(credential ? { credential } : {}) },
        }),
      );
    },
    async probeConnection(id: string) {
      return backendData(await client.POST('/api/v1/agent/connections/{id}/probe', { params: { path: { id } } }));
    },
    async revokeConnection(id: string) {
      return backendData(await client.DELETE('/api/v1/agent/connections/{id}', { params: { path: { id } } }));
    },
    async connectionGrants(id: string) {
      return backendData(await client.GET('/api/v1/agent/connections/{id}/grants', { params: { path: { id } } }));
    },
    async grantConnection(id: string, operationId: string, tool: string, seconds: number) {
      return backendData(
        await client.PUT('/api/v1/agent/connections/{id}/grants', {
          params: { path: { id } },
          body: { operationId, tool, seconds },
        }),
      );
    },
    async revokeConnectionGrant(id: string) {
      return backendData(await client.DELETE('/api/v1/agent/connection-grants/{id}', { params: { path: { id } } }));
    },
    async clearMemories(operationId: string) {
      return backendData(await client.DELETE('/api/v1/agent/memories', { body: { operationId } }));
    },
    async memories() {
      return backendData(await client.GET('/api/v1/agent/memories'));
    },
    async memorySettings() {
      return backendData(await client.GET('/api/v1/agent/memory-settings'));
    },
    async setMemorySettings(operationId: string, baseRevision: number, enabled: boolean) {
      return backendData(
        await client.PUT('/api/v1/agent/memory-settings', { body: { operationId, baseRevision, enabled } }),
      );
    },
    async saveMemory(
      operationId: string,
      content: string,
      sourceConversationId?: string,
      id?: string,
      baseRevision = 0,
    ) {
      const body = { operationId, content, baseRevision, ...(sourceConversationId ? { sourceConversationId } : {}) };
      return id
        ? backendData(await client.PATCH('/api/v1/agent/memories/{id}', { params: { path: { id } }, body }))
        : backendData(await client.POST('/api/v1/agent/memories', { body }));
    },
    async revokeMemory(id: string, operationId: string, baseRevision: number) {
      return backendData(
        await client.DELETE('/api/v1/agent/memories/{id}', {
          params: { path: { id } },
          body: { operationId, baseRevision },
        }),
      );
    },
    async captureGrants(id: string) {
      return backendData(
        await client.GET('/api/v1/agent/conversations/{id}/capture-grants', { params: { path: { id } } }),
      );
    },
    async grantCapture(id: string, operationId: string, seconds: number) {
      return backendData(
        await client.POST('/api/v1/agent/conversations/{id}/capture-grants', {
          params: { path: { id } },
          body: { operationId, seconds },
        }),
      );
    },
    async revokeCaptureGrant(id: string) {
      return backendData(await client.DELETE('/api/v1/agent/capture-grants/{id}', { params: { path: { id } } }));
    },
    async searchContext(q: string) {
      return backendData(await client.GET('/api/v1/agent/context-documents', { params: { query: { q } } }));
    },
    async material(id: string, materialId: string, offset: number) {
      return backendData(
        await client.GET('/api/v1/agent/tasks/{id}/materials/{materialId}', {
          params: { path: { id, materialId }, query: { offset } },
        }),
      );
    },
    async steer(id: string, operationId: string, baseRevision: number, instruction: string) {
      return backendData(
        await client.POST('/api/v1/agent/tasks/{id}/steer', {
          params: { path: { id } },
          body: { operationId, baseRevision, instruction },
        }),
      );
    },
    async resume(id: string, operationId: string, baseRevision: number) {
      return backendData(
        await client.POST('/api/v1/agent/tasks/{id}/resume', {
          params: { path: { id } },
          body: { operationId, baseRevision },
        }),
      );
    },
    async edit(id: string, operationId: string, baseRevision: number, instruction: string) {
      return backendData(
        await client.PATCH('/api/v1/agent/tasks/{id}', {
          params: { path: { id } },
          body: { operationId, baseRevision, instruction },
        }),
      );
    },
    async cancel(id: string) {
      return backendData(await client.POST('/api/v1/agent/tasks/{id}/cancel', { params: { path: { id } } }));
    },
    async proposal(id: string) {
      return backendData(await client.GET('/api/v1/agent/proposals/{id}', { params: { path: { id } } }));
    },
    async decide(id: string, action: 'confirm' | 'reject', operationId: string, digest: string) {
      const path =
        action === 'confirm' ? '/api/v1/agent/proposals/{id}/confirm' : '/api/v1/agent/proposals/{id}/reject';
      return backendData(await client.POST(path, { params: { path: { id } }, body: { operationId, digest } }));
    },
    async operation(operationId: string) {
      return backendData(
        await client.GET('/api/v1/agent/operations/{operationId}', { params: { path: { operationId } } }),
      );
    },
    async *observe(id: string, after: number, signal: AbortSignal) {
      const url = new URL(`/api/v1/agent/conversations/${encodeURIComponent(id)}/events`, origin);
      url.searchParams.set('after', String(after));
      const response = await transport(url, { signal, headers: { Accept: 'text/event-stream' } });
      if (!response.ok || !response.body || !response.headers.get('content-type')?.startsWith('text/event-stream')) {
        await response.body?.cancel();
        throw new TaskResyncRequired();
      }
      const reader = response.body.getReader();
      async function* chunks() {
        try {
          for (;;) {
            const next = await reader.read();
            if (next.done) return;
            yield next.value;
          }
        } finally {
          await reader.cancel().catch(() => {});
          reader.releaseLock();
        }
      }
      yield* parseTaskEvents(chunks(), id);
    },
  };
}
export type PersonalAgentApi = ReturnType<typeof createPersonalAgentApi>;
