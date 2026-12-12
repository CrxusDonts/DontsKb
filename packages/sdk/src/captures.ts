import type {
  CaptureInput,
  CaptureListQuery,
  CapturePatchInput,
  CapturePromoteInput,
  ClientTransport,
  RequestSettings,
} from './client.js';
import { withCreationRecovery } from './write-outcomes.js';

function signalOption(settings?: RequestSettings) {
  return settings?.signal ? { signal: settings.signal } : {};
}

export function createCaptureClient(call: ClientTransport['call']) {
  return {
    create: (body: CaptureInput, settings?: RequestSettings) =>
      call(client => client.POST('/api/v1/captures', { body: structuredClone(body), ...signalOption(settings) })),
    list: (query: CaptureListQuery = {}, settings?: RequestSettings) =>
      call(client => client.GET('/api/v1/captures', { params: { query }, ...signalOption(settings) })),
    get: (id: string, settings?: RequestSettings) =>
      call(client => client.GET('/api/v1/captures/{id}', { params: { path: { id } }, ...signalOption(settings) })),
    patch: (id: string, body: CapturePatchInput, settings?: RequestSettings) =>
      call(client =>
        client.PATCH('/api/v1/captures/{id}', {
          params: { path: { id } },
          body: structuredClone(body),
          ...signalOption(settings),
        }),
      ),
    addTag: (id: string, name: string, settings?: RequestSettings) =>
      call(client =>
        client.POST('/api/v1/captures/{id}/tags', {
          params: { path: { id } },
          body: { name },
          ...signalOption(settings),
        }),
      ),
    removeTag: (id: string, name: string, settings?: RequestSettings) =>
      call(client =>
        client.DELETE('/api/v1/captures/{id}/tags/{name}', {
          params: { path: { id, name } },
          ...signalOption(settings),
        }),
      ),
    addEntry: (id: string, body: string, settings?: RequestSettings) =>
      call(client =>
        client.POST('/api/v1/captures/{id}/entries', {
          params: { path: { id } },
          body: { body },
          ...signalOption(settings),
        }),
      ),
    updateEntry: (id: string, entryId: string, body: string, settings?: RequestSettings) =>
      call(client =>
        client.PATCH('/api/v1/captures/{id}/entries/{entryId}', {
          params: { path: { id, entryId } },
          body: { body },
          ...signalOption(settings),
        }),
      ),
    deleteEntry: (id: string, entryId: string, settings?: RequestSettings) =>
      call(client =>
        client.DELETE('/api/v1/captures/{id}/entries/{entryId}', {
          params: { path: { id, entryId } },
          ...signalOption(settings),
        }),
      ),
    trash: (id: string, settings?: RequestSettings) =>
      call(client =>
        client.POST('/api/v1/captures/{id}/trash', { params: { path: { id } }, ...signalOption(settings) }),
      ),
    restore: (id: string, settings?: RequestSettings) =>
      call(client =>
        client.POST('/api/v1/captures/{id}/restore', { params: { path: { id } }, ...signalOption(settings) }),
      ),
    deletePermanently: (id: string, settings?: RequestSettings) =>
      call(client => client.DELETE('/api/v1/captures/{id}', { params: { path: { id } }, ...signalOption(settings) })),
    refreshSnapshot: (id: string, settings?: RequestSettings) =>
      call(client =>
        client.POST('/api/v1/captures/{id}/refresh-snapshot', {
          params: { path: { id } },
          ...signalOption(settings),
        }),
      ),
    reEnrich: (id: string, settings?: RequestSettings) =>
      call(client =>
        client.POST('/api/v1/captures/{id}/re-enrich', { params: { path: { id } }, ...signalOption(settings) }),
      ),
    promoteToDocument: (id: string, body?: CapturePromoteInput, settings?: RequestSettings) =>
      withCreationRecovery(
        body?.clientOperationId,
        '请保留同一卡片、clientOperationId、标题和目标位置重试转正。',
        call(client =>
          client.POST('/api/v1/captures/{id}/promote-document', {
            params: { path: { id } },
            ...(body !== undefined ? { body: structuredClone(body) } : {}),
            ...signalOption(settings),
          }),
        ),
      ),
    listTags: (settings?: RequestSettings) =>
      call(client => client.GET('/api/v1/captures/tags', signalOption(settings))),
    stats: (settings?: RequestSettings) => call(client => client.GET('/api/v1/captures/stats', signalOption(settings))),
  };
}
