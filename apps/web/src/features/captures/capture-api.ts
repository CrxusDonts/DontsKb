import { BackendApiError, type BackendComponents, backendData, createBackendClient } from '@dontskb/api-client';
import { useMemo } from 'react';
import { useBackendClient } from '../../app/providers';
import { useCaptureCountEvents } from './capture-count-events';

type Schemas = BackendComponents['schemas'];

export type CaptureCard = Schemas['CaptureCard'];
export type CaptureDetail = Schemas['CaptureDetail'];
export type CaptureAsset = Schemas['CaptureAsset'];
export type CaptureTag = Schemas['CaptureTag'];
export type CaptureTagOrigin = CaptureTag['origin'];
export type CaptureEntry = Schemas['CaptureEntry'];
export type CaptureSnapshotSummary = Schemas['CaptureSnapshotSummary'];
export type CaptureSnapshotDetail = Schemas['CaptureSnapshotDetail'];
export type CaptureEnrichment = Schemas['CaptureEnrichment'];
export type CaptureStats = Schemas['CaptureStats'];
export type CaptureTagSummary = Schemas['CaptureTagSummary'];
export type CaptureCreateRequest = Schemas['CaptureCreateRequest'];
export type CaptureCreateResult = Schemas['CaptureCreateResult'];
export type CapturePatchRequest = Schemas['CapturePatchRequest'];
export type CapturePromoteRequest = Schemas['CapturePromoteRequest'];
export type CapturePromoteResult = Schemas['CapturePromoteResult'];
export type ClientSnapshotRequest = Schemas['ClientSnapshotRequest'];

export type CaptureView = 'all' | 'pinned' | 'archived' | 'trashed' | 'random';
export type CaptureKind = CaptureCard['kind'];

export interface CaptureFilters {
  view?: CaptureView;
  kind?: CaptureKind;
  tag?: string;
  q?: string;
}

export interface CapturePage {
  items: CaptureCard[];
  nextCursor: string | null;
}

export class CaptureRejectedError extends Error {}

export class CaptureAssetRejectedError extends CaptureRejectedError {
  constructor() {
    super('附件已失效，可重新上传，或仅保存文字和链接。');
  }
}

export class UnknownOutcomeError extends Error {
  constructor() {
    super('尚未确认保存结果。内容已留在本机，请重试保存以确认结果。');
  }
}

export class CaptureRevisionConflictError extends Error {
  constructor() {
    super('卡片已在其他位置更新，请刷新后再试。');
  }
}

export class CaptureOperationConflictError extends Error {
  constructor(message = '后台任务正在处理中，请稍候再试。') {
    super(message);
  }
}

type Client = ReturnType<typeof createBackendClient>;

export const captureKeys = {
  root: ['captures'] as const,
  tags: ['captures', 'tags'] as const,
  stats: ['captures', 'stats'] as const,
  list: (filters: CaptureFilters) =>
    [
      'captures',
      'list',
      {
        view: filters.view ?? 'all',
        kind: filters.kind ?? null,
        tag: filters.tag?.trim() || null,
        q: filters.q?.trim() ?? '',
      },
    ] as const,
  detail: (id: string) => ['captures', 'detail', id] as const,
};

/** 将收集详情投影为列表卡片模型，供缓存同步与乐观插入复用。 */
export function toCaptureCard(detail: CaptureDetail): CaptureCard {
  const { entries, snapshot, ...rest } = detail;
  const latestEntry = entries.length > 0 ? entries[entries.length - 1]! : null;
  return {
    ...rest,
    snapshot: snapshot
      ? {
          status: snapshot.status,
          origin: snapshot.origin,
          title: snapshot.title,
          description: snapshot.description,
          siteName: snapshot.siteName,
          author: snapshot.author,
          coverAssetId: snapshot.coverAssetId,
          coverWidth: snapshot.coverWidth,
          coverHeight: snapshot.coverHeight,
          hasReadableContent: snapshot.hasReadableContent,
          errorCode: snapshot.errorCode,
          fetchedAt: snapshot.fetchedAt,
        }
      : null,
    entryCount: entries.length,
    latestEntry,
  };
}

export async function listCaptures(
  client: Client,
  options: CaptureFilters & { cursor?: string; limit?: number } = {},
  signal?: AbortSignal,
): Promise<CapturePage> {
  const query: {
    view?: CaptureView;
    kind?: CaptureKind;
    tag?: string;
    q?: string;
    cursor?: string;
    limit?: number;
  } = {};
  if (options.view) query.view = options.view;
  if (options.kind) query.kind = options.kind;
  const tag = options.tag?.trim();
  if (tag) query.tag = tag;
  const q = options.q?.trim();
  if (q) query.q = q;
  if (options.cursor) query.cursor = options.cursor;
  if (options.limit !== undefined) query.limit = options.limit;

  const page = backendData(
    await client.GET('/api/v1/captures', {
      params: { query },
      ...(signal ? { signal } : {}),
    }),
  );
  return {
    items: page.items,
    nextCursor: page.nextCursor ?? null,
  };
}

export async function getCapture(client: Client, id: string, signal?: AbortSignal): Promise<CaptureDetail> {
  return backendData(
    await client.GET('/api/v1/captures/{id}', {
      params: { path: { id } },
      ...(signal ? { signal } : {}),
    }),
  );
}

const AUTH_FAILURE_STATUSES = new Set([401, 403, 407]);
const AUTH_FAILURE_CODES = new Set(['unauthenticated', 'invalid_credentials']);

export async function createCapture(client: Client, input: CaptureCreateRequest): Promise<CaptureCreateResult> {
  try {
    const body: CaptureCreateRequest = {
      clientOperationId: input.clientOperationId,
      ...(input.rawText !== undefined ? { rawText: input.rawText } : {}),
      ...(input.sourceUrl !== undefined ? { sourceUrl: input.sourceUrl } : {}),
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.entry !== undefined ? { entry: input.entry } : {}),
      ...(input.tags !== undefined ? { tags: input.tags } : {}),
      ...(input.assetIds !== undefined ? { assetIds: input.assetIds } : {}),
      ...(input.clientSnapshot !== undefined ? { clientSnapshot: input.clientSnapshot } : {}),
    };
    const result = await client.POST('/api/v1/captures', { body });
    const status = result.response.status;
    if (
      !result.response.ok &&
      status >= 400 &&
      status < 500 &&
      !AUTH_FAILURE_STATUSES.has(status) &&
      ![408, 429].includes(status)
    ) {
      try {
        backendData(result);
      } catch (error) {
        if (error instanceof BackendApiError && AUTH_FAILURE_CODES.has(error.code)) {
          throw error;
        }
        if (status === 404) {
          if (error instanceof BackendApiError && error.code === 'not_found' && (input.assetIds?.length ?? 0) > 0) {
            throw new CaptureAssetRejectedError();
          }
          throw new UnknownOutcomeError();
        }
        throw new CaptureRejectedError(error instanceof Error ? error.message : '保存被拒绝，请检查内容。');
      }
    }
    return backendData(result);
  } catch (error) {
    if (error instanceof CaptureRejectedError) throw error;
    throw new UnknownOutcomeError();
  }
}

export async function patchCapture(client: Client, id: string, input: CapturePatchRequest): Promise<CaptureDetail> {
  const result = await client.PATCH('/api/v1/captures/{id}', {
    params: { path: { id } },
    body: input,
  });
  if (result.response.status === 409) throw new CaptureRevisionConflictError();
  return backendData(result);
}

export async function addCaptureTag(client: Client, id: string, name: string): Promise<CaptureDetail> {
  return backendData(
    await client.POST('/api/v1/captures/{id}/tags', {
      params: { path: { id } },
      body: { name },
    }),
  );
}

export async function removeCaptureTag(client: Client, id: string, name: string): Promise<CaptureDetail> {
  return backendData(
    await client.DELETE('/api/v1/captures/{id}/tags/{name}', {
      params: { path: { id, name } },
    }),
  );
}

export async function addCaptureEntry(client: Client, id: string, body: string): Promise<CaptureDetail> {
  return backendData(
    await client.POST('/api/v1/captures/{id}/entries', {
      params: { path: { id } },
      body: { body },
    }),
  );
}

export async function updateCaptureEntry(
  client: Client,
  id: string,
  entryId: string,
  body: string,
): Promise<CaptureDetail> {
  return backendData(
    await client.PATCH('/api/v1/captures/{id}/entries/{entryId}', {
      params: { path: { id, entryId } },
      body: { body },
    }),
  );
}

export async function deleteCaptureEntry(client: Client, id: string, entryId: string): Promise<CaptureDetail> {
  return backendData(
    await client.DELETE('/api/v1/captures/{id}/entries/{entryId}', {
      params: { path: { id, entryId } },
    }),
  );
}

export async function trashCapture(client: Client, id: string): Promise<CaptureDetail> {
  const result = await client.POST('/api/v1/captures/{id}/trash', {
    params: { path: { id } },
  });
  if (result.response.status === 409) throw new CaptureRevisionConflictError();
  return backendData(result);
}

export async function restoreCapture(client: Client, id: string): Promise<CaptureDetail> {
  const result = await client.POST('/api/v1/captures/{id}/restore', {
    params: { path: { id } },
  });
  if (result.response.status === 409) throw new CaptureRevisionConflictError();
  return backendData(result);
}

export async function deleteCapturePermanently(client: Client, id: string): Promise<void> {
  backendData(
    await client.DELETE('/api/v1/captures/{id}', {
      params: { path: { id } },
    }),
  );
}

export async function refreshCaptureSnapshot(client: Client, id: string): Promise<CaptureDetail> {
  const result = await client.POST('/api/v1/captures/{id}/refresh-snapshot', {
    params: { path: { id } },
  });
  if (result.response.status === 409) {
    throw new CaptureOperationConflictError('网页快照正在抓取中，请稍候再试。');
  }
  return backendData(result);
}

export async function reEnrichCapture(client: Client, id: string): Promise<CaptureDetail> {
  const result = await client.POST('/api/v1/captures/{id}/re-enrich', {
    params: { path: { id } },
  });
  if (result.response.status === 409) {
    throw new CaptureOperationConflictError('AI 理解正在运行中，请稍候再试。');
  }
  return backendData(result);
}

export async function promoteCaptureToDocument(
  client: Client,
  id: string,
  input?: CapturePromoteRequest,
): Promise<CapturePromoteResult> {
  return backendData(
    await client.POST('/api/v1/captures/{id}/promote-document', {
      params: { path: { id } },
      ...(input ? { body: input } : {}),
    }),
  );
}

export async function listCaptureTags(client: Client, signal?: AbortSignal): Promise<CaptureTagSummary[]> {
  return backendData(await client.GET('/api/v1/captures/tags', signal ? { signal } : {})).items ?? [];
}

export async function getCaptureStats(client: Client, signal?: AbortSignal): Promise<CaptureStats> {
  return backendData(await client.GET('/api/v1/captures/stats', signal ? { signal } : {}));
}

export interface CaptureApi {
  list(options?: CaptureFilters & { cursor?: string; limit?: number }, signal?: AbortSignal): Promise<CapturePage>;
  get(id: string, signal?: AbortSignal): Promise<CaptureDetail>;
  create(input: CaptureCreateRequest): Promise<CaptureCreateResult>;
  patch(id: string, input: CapturePatchRequest): Promise<CaptureDetail>;
  addTag(id: string, name: string): Promise<CaptureDetail>;
  removeTag(id: string, name: string): Promise<CaptureDetail>;
  addEntry(id: string, body: string): Promise<CaptureDetail>;
  updateEntry(id: string, entryId: string, body: string): Promise<CaptureDetail>;
  deleteEntry(id: string, entryId: string): Promise<CaptureDetail>;
  trash(id: string): Promise<CaptureDetail>;
  restore(id: string): Promise<CaptureDetail>;
  deletePermanently(id: string): Promise<void>;
  refreshSnapshot(id: string): Promise<CaptureDetail>;
  reEnrich(id: string): Promise<CaptureDetail>;
  promoteToDocument(id: string, input?: CapturePromoteRequest): Promise<CapturePromoteResult>;
  listTags(signal?: AbortSignal): Promise<CaptureTagSummary[]>;
  getStats(signal?: AbortSignal): Promise<CaptureStats>;
}

export type CaptureWriterApi = Pick<CaptureApi, 'create' | 'get'>;
export type CaptureDetailApi = Pick<
  CaptureApi,
  | 'get'
  | 'patch'
  | 'addTag'
  | 'removeTag'
  | 'addEntry'
  | 'updateEntry'
  | 'deleteEntry'
  | 'trash'
  | 'restore'
  | 'deletePermanently'
  | 'refreshSnapshot'
  | 'reEnrich'
  | 'promoteToDocument'
>;

export function createCaptureApi(client: Client): CaptureApi {
  return {
    list: (options, signal) => listCaptures(client, options, signal),
    get: (id, signal) => getCapture(client, id, signal),
    create: input => createCapture(client, input),
    patch: (id, input) => patchCapture(client, id, input),
    addTag: (id, name) => addCaptureTag(client, id, name),
    removeTag: (id, name) => removeCaptureTag(client, id, name),
    addEntry: (id, body) => addCaptureEntry(client, id, body),
    updateEntry: (id, entryId, body) => updateCaptureEntry(client, id, entryId, body),
    deleteEntry: (id, entryId) => deleteCaptureEntry(client, id, entryId),
    trash: id => trashCapture(client, id),
    restore: id => restoreCapture(client, id),
    deletePermanently: id => deleteCapturePermanently(client, id),
    refreshSnapshot: id => refreshCaptureSnapshot(client, id),
    reEnrich: id => reEnrichCapture(client, id),
    promoteToDocument: (id, input) => promoteCaptureToDocument(client, id, input),
    listTags: signal => listCaptureTags(client, signal),
    getStats: signal => getCaptureStats(client, signal),
  };
}

export function createCaptureWriterApi(client: Client): CaptureWriterApi {
  return {
    create: input => createCapture(client, input),
    get: (id, signal) => getCapture(client, id, signal),
  };
}

export function useCaptureApi(override?: CaptureApi) {
  useCaptureCountEvents(captureCreatedEvent);
  const client = useBackendClient();
  return useMemo(() => override ?? createCaptureApi(client), [override, client]);
}

export function useCaptureWriterApi(override?: CaptureWriterApi) {
  const client = useBackendClient();
  return useMemo(() => override ?? createCaptureWriterApi(client), [override, client]);
}

/** 本地新建卡片广播事件；携带卡片快照时可用于当前列表即时插入。 */
export const captureCreatedEvent = 'dontskb:capture-created';
export function notifyCaptureCreated(capture?: CaptureCard | CaptureDetail) {
  const card = capture ? ('entries' in capture ? toCaptureCard(capture) : capture) : undefined;
  window.dispatchEvent(new CustomEvent(captureCreatedEvent, { detail: card }));
}
