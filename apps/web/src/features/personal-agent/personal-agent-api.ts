import { BackendApiError, type BackendComponents, backendData, createBackendClient } from '@dontskb/api-client';
import type { ReasoningEffort } from './composer/effort-options';
import { parseTaskEvents, TaskResyncRequired } from './runtime/task-stream';

const SSE_WATCHDOG_TIMEOUT_MS = 30_000;
export const COMPACTION_TIMEOUT_MS = 105_000;
const FATAL_SSE_STATUSES = new Set([401, 403, 404]);

// The server sends a heartbeat within 15 seconds and rotates observations after 24 seconds.
function awaitObservation<T>(operation: Promise<T>, controller: AbortController): Promise<T> {
  const { signal } = controller;
  let timer: ReturnType<typeof setTimeout>;
  let onAbort: () => void;
  return new Promise<T>((resolve, reject) => {
    onAbort = () => reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) onAbort();
    timer = setTimeout(() => controller.abort(new TaskResyncRequired()), SSE_WATCHDOG_TIMEOUT_MS);
    operation.then(resolve, reject);
  }).finally(() => {
    clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);
  });
}

async function withRequestTimeout<T>(
  timeoutMs: number,
  run: (signal: AbortSignal) => Promise<T>,
  externalSignal?: AbortSignal,
): Promise<T> {
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort(externalSignal?.reason);
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort(externalSignal.reason);
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(new DOMException('Request timed out', 'TimeoutError')), timeoutMs);
  try {
    return await run(controller.signal);
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}
export function createPersonalAgentApi(
  client: ReturnType<typeof createBackendClient>,
  transport: typeof fetch,
  origin: string,
) {
  return {
    async messagePage(id: string, cursor: string, signal?: AbortSignal) {
      return backendData(
        await client.GET('/api/v1/agent/tasks/{id}/messages', {
          params: { path: { id }, query: { cursor } },
          signal: signal ?? null,
        }),
      );
    },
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
    async workspace(id: string, signal?: AbortSignal) {
      return backendData(
        await client.GET('/api/v1/agent/tasks/{id}/workspace', {
          params: { path: { id } },
          signal: signal ?? null,
        }),
      );
    },
    async delegatedTaskDetail(taskId: string, childId: string, afterStep?: number, signal?: AbortSignal) {
      return backendData(
        await client.GET('/api/v1/agent/tasks/{id}/delegated/{childId}', {
          params: {
            path: { id: taskId, childId },
            ...(afterStep !== undefined ? { query: { afterStep } } : {}),
          },
          signal: signal ?? null,
        }),
      );
    },
    async cancelDelegatedTask(taskId: string, childId: string) {
      return backendData(
        await client.POST('/api/v1/agent/tasks/{id}/delegated/{childId}/cancel', {
          params: { path: { id: taskId, childId } },
        }),
      );
    },
    async list(signal?: AbortSignal) {
      return backendData(await client.GET('/api/v1/agent/conversations', { signal: signal ?? null }));
    },
    async approvalSettings(signal?: AbortSignal) {
      return backendData(await client.GET('/api/v1/agent/approval-settings', { signal: signal ?? null }));
    },
    async updateApprovalSettings(body: BackendComponents['schemas']['AgentApprovalSettingsMutation']) {
      return backendData(await client.PUT('/api/v1/agent/approval-settings', { body }));
    },
    async create(
      operationId: string,
      initialModelSelection?: BackendComponents['schemas']['AgentModelSelection'],
      initialApprovalMode?: 'default' | 'bypass',
      initialReasoningEffort?: ReasoningEffort | null,
    ) {
      return backendData(
        await client.POST('/api/v1/agent/conversations', {
          body: {
            operationId,
            ...(initialModelSelection ? { initialModelSelection } : {}),
            ...(initialApprovalMode ? { initialApprovalMode } : {}),
            ...(initialReasoningEffort !== undefined && initialReasoningEffort !== null
              ? { initialReasoningEffort }
              : {}),
          },
        }),
      );
    },
    async updateApprovalMode(id: string, approvalMode: 'default' | 'bypass') {
      return backendData(
        await client.PUT('/api/v1/agent/conversations/{id}/approval-mode', {
          params: { path: { id } },
          body: { approvalMode },
        }),
      );
    },
    async updateReasoningEffort(id: string, reasoningEffort: ReasoningEffort | null) {
      return backendData(
        await client.PUT('/api/v1/agent/conversations/{id}/reasoning-effort', {
          params: { path: { id } },
          body: { reasoningEffort },
        }),
      );
    },
    async fork(id: string, body: BackendComponents['schemas']['AgentConversationForkRequest']) {
      return backendData(
        await client.POST('/api/v1/agent/conversations/{id}/forks', {
          params: { path: { id } },
          body,
        }),
      );
    },
    async compactConversation(
      id: string,
      body: BackendComponents['schemas']['AgentConversationCompactionRequest'],
      signal?: AbortSignal,
    ) {
      return withRequestTimeout(
        COMPACTION_TIMEOUT_MS,
        timeoutSignal =>
          client
            .POST('/api/v1/agent/conversations/{id}/compactions', {
              params: { path: { id } },
              body,
              signal: timeoutSignal,
            })
            .then(backendData),
        signal,
      );
    },
    async renameConversation(id: string, title: string) {
      return backendData(
        await client.PUT('/api/v1/agent/conversations/{id}/title', {
          params: { path: { id } },
          body: { title },
        }),
      );
    },
    async conversationModel(conversation: string, signal?: AbortSignal) {
      return backendData(
        await client.GET('/api/v1/agent/conversations/{conversation}/model', {
          params: { path: { conversation } },
          signal: signal ?? null,
        }),
      );
    },
    async selectConversationModel(
      conversation: string,
      body: BackendComponents['schemas']['AgentConversationModelMutation'],
    ) {
      return backendData(
        await client.PUT('/api/v1/agent/conversations/{conversation}/model', {
          params: { path: { conversation } },
          body,
        }),
      );
    },
    async accountSchedules(page: number, pageSize: number, signal?: AbortSignal) {
      return backendData(
        await client.GET('/api/v1/agent/schedules', {
          params: { query: { page, pageSize } },
          signal: signal ?? null,
        }),
      );
    },
    async scheduleRuns(page: number, pageSize: number, scheduleId?: string, signal?: AbortSignal) {
      return backendData(
        await client.GET('/api/v1/agent/schedules/runs', {
          params: { query: { page, pageSize, ...(scheduleId ? { scheduleId } : {}) } },
          signal: signal ?? null,
        }),
      );
    },
    async listSchedules(id: string, signal?: AbortSignal) {
      return backendData(
        await client.GET('/api/v1/agent/conversations/{id}/schedules', {
          params: { path: { id } },
          signal: signal ?? null,
        }),
      );
    },
    async changeSchedule(id: string, scheduleId: string, body: BackendComponents['schemas']['AgentScheduleChange']) {
      return backendData(
        await client.POST('/api/v1/agent/conversations/{id}/schedules/{scheduleId}/changes', {
          params: { path: { id, scheduleId } },
          body,
        }),
      );
    },
    async snapshot(id: string, signal?: AbortSignal) {
      return backendData(
        await client.GET('/api/v1/agent/conversations/{id}/snapshot', {
          params: { path: { id } },
          signal: signal ?? null,
        }),
      );
    },
    async postMessage(id: string, body: BackendComponents['schemas']['AgentPostMessageRequest'], signal?: AbortSignal) {
      return backendData(
        await client.POST('/api/v1/agent/conversations/{id}/messages', {
          params: { path: { id } },
          body,
          ...(signal ? { signal } : {}),
        }),
      );
    },
    async listReferences(
      id: string,
      query?: {
        q?: string | undefined;
        type?: 'material' | 'document' | 'capture' | 'output' | 'proposal' | 'task' | undefined;
        limit?: number | undefined;
      },
      signal?: AbortSignal,
    ) {
      const cleanQuery = query
        ? {
            ...(query.q !== undefined ? { q: query.q } : {}),
            ...(query.type !== undefined ? { type: query.type } : {}),
            ...(query.limit !== undefined ? { limit: query.limit } : {}),
          }
        : undefined;
      return backendData(
        await client.GET('/api/v1/agent/conversations/{id}/references', {
          params: {
            path: { id },
            ...(cleanQuery && Object.keys(cleanQuery).length > 0 ? { query: cleanQuery } : {}),
          },
          ...(signal ? { signal } : {}),
        }),
      );
    },
    async connectionOptions() {
      return backendData(await client.GET('/api/v1/agent/connection-options'));
    },
    async connections() {
      return backendData(await client.GET('/api/v1/agent/connections'));
    },
    async createConnection(body: BackendComponents['schemas']['AgentMcpCreate']) {
      return backendData(await client.POST('/api/v1/agent/connections', { body }));
    },
    async startConnectionOAuth(id: string) {
      return backendData(await client.POST('/api/v1/agent/connections/{id}/oauth/start', { params: { path: { id } } }));
    },
    async authorizeMcp(id: string, body: BackendComponents['schemas']['AgentMcpAccessDecision']) {
      return backendData(
        await client.POST('/api/v1/agent/proposals/{id}/authorize-mcp', { params: { path: { id } }, body }),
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
    async embeddingSettings(signal?: AbortSignal) {
      return backendData(await client.GET('/api/v1/agent/embedding-settings', { signal: signal ?? null }));
    },
    async updateEmbeddingSettings(body: BackendComponents['schemas']['AgentEmbeddingSettingsMutation']) {
      return backendData(await client.PUT('/api/v1/agent/embedding-settings', { body }));
    },
    async testEmbeddingSettings(body: BackendComponents['schemas']['AgentEmbeddingTestRequest']) {
      return backendData(await client.POST('/api/v1/agent/embedding-settings/test', { body }));
    },
    async correctMemory(id: string, baseRevision: number, content: string, operationId: string) {
      return backendData(
        await client.PATCH('/api/v1/agent/memories/{id}', {
          params: { path: { id } },
          body: { operationId, baseRevision, content },
        }),
      );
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
    async material(id: string, materialId: string, offset: number, signal?: AbortSignal) {
      return backendData(
        await client.GET('/api/v1/agent/tasks/{id}/materials/{materialId}', {
          params: { path: { id, materialId }, query: { offset } },
          ...(signal ? { signal } : {}),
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
    async queueAction(id: string, body: BackendComponents['schemas']['AgentQueueAction']) {
      return backendData(
        await client.POST('/api/v1/agent/tasks/{id}/queue-action', { params: { path: { id } }, body }),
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
    async respond(
      id: string,
      operationId: string,
      digest: string,
      skipped: boolean,
      answers: BackendComponents['schemas']['AgentUserInputAnswer'][],
    ) {
      return backendData(
        await client.POST('/api/v1/agent/proposals/{id}/respond', {
          params: { path: { id } },
          body: { operationId, digest, skipped, answers },
        }),
      );
    },
    async operation(operationId: string) {
      return backendData(
        await client.GET('/api/v1/agent/operations/{operationId}', { params: { path: { operationId } } }),
      );
    },
    async restoreDocumentVersion(documentId: string, revision: number, baseRevision: number) {
      return backendData(
        await client.POST('/api/v1/documents/{id}/versions/{revision}/restore', {
          params: { path: { id: documentId, revision } },
          body: { baseRevision },
        }),
      );
    },
    async *observe(id: string, after: number, signal: AbortSignal) {
      const url = new URL(`/api/v1/agent/conversations/${encodeURIComponent(id)}/events`, origin);
      url.searchParams.set('after', String(after));
      const observation = new AbortController();
      const abort = () => observation.abort(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) abort();
      let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
      try {
        if (observation.signal.aborted) throw observation.signal.reason;
        const response = await awaitObservation(
          transport(url, { signal: observation.signal, headers: { Accept: 'text/event-stream' } }).then(response => {
            if (observation.signal.aborted) {
              void response.body?.cancel().catch(() => {});
              throw observation.signal.reason;
            }
            return response;
          }),
          observation,
        );
        if (!response.ok) {
          await response.body?.cancel();
          if (FATAL_SSE_STATUSES.has(response.status)) {
            throw new BackendApiError(response.status, 'sse_fatal', response.statusText || '无法连接对话事件流。');
          }
          throw new TaskResyncRequired();
        }
        if (!response.body || !response.headers.get('content-type')?.startsWith('text/event-stream')) {
          await response.body?.cancel();
          throw new TaskResyncRequired();
        }
        reader = response.body.getReader();
        const bodyReader = reader;
        async function* chunks() {
          for (;;) {
            const next = await awaitObservation(bodyReader.read(), observation);
            if (next.done) return;
            yield next.value;
          }
        }
        yield* parseTaskEvents(chunks(), id);
      } finally {
        signal.removeEventListener('abort', abort);
        observation.abort();
        if (reader) {
          await reader.cancel().catch(() => {});
          reader.releaseLock();
        }
      }
    },
  };
}
export type PersonalAgentApi = ReturnType<typeof createPersonalAgentApi>;
export type AgentEmbeddingSettings = BackendComponents['schemas']['AgentEmbeddingSettingsView'];
export type AgentEmbeddingSettingsMutation = BackendComponents['schemas']['AgentEmbeddingSettingsMutation'];
export type AgentEmbeddingTestRequest = BackendComponents['schemas']['AgentEmbeddingTestRequest'];
export type AgentEmbeddingTestResponse = BackendComponents['schemas']['AgentEmbeddingTestResponse'];
export type AgentEmbeddingApi = Pick<
  PersonalAgentApi,
  'embeddingSettings' | 'updateEmbeddingSettings' | 'testEmbeddingSettings'
>;
