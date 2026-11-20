import { BackendApiError, type BackendComponents, backendData, createBackendClient } from '@dontskb/api-client';
import { useMemo } from 'react';
import { useCaptureCountEvents } from './capture-count-events';
import { useBackendClient } from '../../app/providers';

type BackendCapture = BackendComponents['schemas']['Capture'];
export type CaptureTagSummary = BackendComponents['schemas']['CaptureTagSummary'];
export type CaptureRelatedDocument = BackendComponents['schemas']['CaptureRelatedDocument'];
export type CaptureDuplicateSummary = BackendComponents['schemas']['CaptureDuplicateSummary'];
export type CaptureRelated = BackendComponents['schemas']['CaptureRelated'];
/** 收集卡片的界面类型；预览元数据与标签在界面模型中兼容旧测试夹具。 */
export type Capture = Omit<
  BackendCapture,
  | 'linkedDocuments'
  | 'tags'
  | 'previewTitle'
  | 'previewDescription'
  | 'previewSiteName'
  | 'previewImageAssetId'
  | 'previewStatus'
  | 'previewSourceRevision'
> & {
  tags?: string[] | undefined;
  linkedDocuments?: BackendCapture['linkedDocuments'];
  documentLinks?: { documentId: string; title: string; status: 'active' | 'trashed' }[];
  organization?: { linkedDocumentCount: number; generatedDocumentCount: number; trashedDocumentCount: number };
  enrichment?: {
    status: 'pending' | 'extracting' | 'summarizing' | 'ready' | 'unavailable' | 'skipped';
    title: string | null;
    summary: string | null;
    errorCode: string | null;
  } | null;
  previewTitle?: string | null;
  previewDescription?: string | null;
  previewSiteName?: string | null;
  previewImageAssetId?: string | null;
  previewStatus?: 'pending' | 'ready' | 'unavailable' | null | undefined;
  previewSourceRevision?: number | null;
};
export interface CapturePage {
  items: Capture[];
  nextCursor: string | null;
  total?: number;
}
export interface CaptureFilters {
  organizationState?: Capture['organizationState'];
  query?: string;
  kind?: Capture['kind'];
  source?: Capture['source'];
  tag?: string;
  trashed?: boolean;
  unorganized?: boolean;
}
export interface CaptureApi {
  get?(id: string, signal?: AbortSignal): Promise<Capture>;
  list(options: CaptureFilters & { cursor?: string; limit: number }, signal?: AbortSignal): Promise<CapturePage>;
  listTags?(signal?: AbortSignal): Promise<CaptureTagSummary[]>;
}
export type CaptureCreateInput = Omit<BackendComponents['schemas']['CaptureCreateRequest'], 'assetIds' | 'tags'> & {
  assetIds?: string[];
  tags?: string[];
};
export type CaptureUpdateInput = BackendComponents['schemas']['CaptureEditRequest'];
export interface CaptureReceipt {
  captureId: string;
  revision: number;
  capture?: Capture;
  /** UI navigation path derived from the acknowledged ID, never a server URL grant. */
  webPath?: string;
  previewStatus?: 'pending' | 'ready' | 'unavailable' | null;
  duplicateUrl?: boolean;
}
export interface CaptureWriterApi {
  create(input: CaptureCreateInput): Promise<CaptureReceipt>;
  get(id: string): Promise<Capture>;
}
export type CaptureUrlPreview = BackendComponents['schemas']['CaptureUrlPreview'];
export interface CaptureDetailApi {
  urlPreview?(id: string, signal?: AbortSignal): Promise<CaptureUrlPreview>;
  retryUrlPreview?(id: string): Promise<CaptureUrlPreview>;
  relatedDocuments?(id: string, limit?: number, signal?: AbortSignal): Promise<CaptureRelated>;
  get(id: string, signal?: AbortSignal): Promise<Capture>;
  update(id: string, input: CaptureUpdateInput): Promise<CaptureReceipt>;
  trash(id: string, baseRevision: number): Promise<CaptureReceipt>;
  restore(id: string, baseRevision: number): Promise<CaptureReceipt>;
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
    super('卡片已在其他位置更新');
  }
}
function toCapture(value: BackendCapture): Capture {
  return {
    ...value,
    documentLinks: value.linkedDocuments.map(link => ({
      documentId: link.id,
      title: link.title,
      status: link.trashed ? 'trashed' : 'active',
    })),
  };
}
function receipt(value: BackendCapture): CaptureReceipt {
  return { captureId: value.id, revision: value.revision, capture: toCapture(value), webPath: `/captures/${value.id}` };
}
type Client = ReturnType<typeof createBackendClient>;
export const captureKeys = {
  root: ['captures'] as const,
  tags: ['captures', 'tags'] as const,
  related: (id: string, revision: number) => ['captures', 'related', id, revision] as const,
  list: (filters: CaptureFilters) =>
    [
      'captures',
      'list',
      {
        organizationState: filters.organizationState ?? null,
        query: filters.query?.trim() ?? '',
        kind: filters.kind ?? null,
        source: filters.source ?? null,
        tag: filters.tag?.trim() ?? null,
        trashed: filters.trashed ?? false,
        unorganized: filters.unorganized ?? false,
      },
    ] as const,
  detail: (id: string) => ['captures', 'detail', id] as const,
};
export function createCaptureApi(client: Client): CaptureApi {
  return {
    async get(id, signal) {
      return toCapture(
        backendData(
          await client.GET('/api/v1/captures/{id}', { params: { path: { id } }, ...(signal ? { signal } : {}) }),
        ),
      );
    },
    async listTags(signal) {
      return backendData(await client.GET('/api/v1/captures/tags', signal ? { signal } : {})).items ?? [];
    },
    async list(options, signal) {
      const pageNumber = options.cursor === undefined ? 1 : Number(options.cursor);
      if (!Number.isSafeInteger(pageNumber) || pageNumber < 1) throw new Error('收集列表页码无效，请刷新后重试。');
      if (options.unorganized && options.organizationState && options.organizationState !== 'pending')
        throw new Error('收集筛选条件冲突，请重新选择。');
      const organizationState = options.unorganized ? 'pending' : options.organizationState;
      const page = backendData(
        await client.GET('/api/v1/captures', {
          params: {
            query: {
              page: pageNumber,
              pageSize: options.limit,
              ...(options.query === undefined ? {} : { q: options.query }),
              ...(options.kind === undefined ? {} : { kind: options.kind }),
              ...(options.source === undefined ? {} : { source: options.source }),
              ...(options.tag === undefined ? {} : { tag: options.tag }),
              ...(options.trashed === undefined ? {} : { trashed: options.trashed }),
              ...(organizationState === undefined ? {} : { organizationState }),
            },
          },
          ...(signal ? { signal } : {}),
        }),
      );
      // Java 接口返回页码和总数；这里转换为界面使用的下一页游标。
      return {
        items: page.items.map(toCapture),
        total: page.total,
        nextCursor: page.page * page.pageSize < page.total ? String(page.page + 1) : null,
      };
    },
  };
}
export function useCaptureApi(override?: CaptureApi) {
  useCaptureCountEvents(captureCreatedEvent);
  const client = useBackendClient();
  return useMemo(() => override ?? createCaptureApi(client), [override, client]);
}
export function createCaptureWriterApi(client: Client): CaptureWriterApi {
  return {
    async create(input) {
      try {
        const result = await client.POST('/api/v1/captures', {
          body: { ...input, assetIds: input.assetIds ?? [], tags: input.tags ?? [] },
        });
        if (
          !result.response.ok &&
          result.response.status >= 400 &&
          result.response.status < 500 &&
          ![408, 429].includes(result.response.status)
        ) {
          try {
            backendData(result);
          } catch (error) {
            if (error instanceof BackendApiError && result.response.status === 404 && error.code === 'not_found')
              throw new CaptureAssetRejectedError();
            throw new CaptureRejectedError(error instanceof Error ? error.message : '保存被拒绝，请检查内容。');
          }
        }
        return receipt(backendData(result));
      } catch (error) {
        if (error instanceof CaptureRejectedError) throw error;
        throw new UnknownOutcomeError();
      }
    },
    async get(id) {
      return toCapture(backendData(await client.GET('/api/v1/captures/{id}', { params: { path: { id } } })));
    },
  };
}
export function createCaptureDetailApi(client: Client): CaptureDetailApi {
  const result = (response: Response, value: () => BackendCapture): CaptureReceipt => {
    if (response.status === 409) throw new CaptureRevisionConflictError();
    return receipt(value());
  };
  return {
    async urlPreview(id, signal) {
      return backendData(
        await client.GET('/api/v1/captures/{id}/url-preview', {
          params: { path: { id } },
          ...(signal ? { signal } : {}),
        }),
      );
    },
    async retryUrlPreview(id) {
      return backendData(await client.POST('/api/v1/captures/{id}/url-preview', { params: { path: { id } } }));
    },
    async relatedDocuments(id, limit = 3, signal) {
      return backendData(
        await client.GET('/api/v1/captures/{id}/related-documents', {
          params: { path: { id }, query: { limit } },
          ...(signal ? { signal } : {}),
        }),
      );
    },
    async get(id, signal) {
      return toCapture(
        backendData(
          await client.GET('/api/v1/captures/{id}', { params: { path: { id } }, ...(signal ? { signal } : {}) }),
        ),
      );
    },
    async update(id, input) {
      const response = await client.PATCH('/api/v1/captures/{id}', { params: { path: { id } }, body: input });
      return result(response.response, () => backendData(response));
    },
    async trash(id, baseRevision) {
      const response = await client.POST('/api/v1/captures/{id}/trash', {
        params: { path: { id } },
        body: { baseRevision },
      });
      return result(response.response, () => backendData(response));
    },
    async restore(id, baseRevision) {
      const response = await client.POST('/api/v1/captures/{id}/restore', {
        params: { path: { id } },
        body: { baseRevision },
      });
      return result(response.response, () => backendData(response));
    },
  };
}
export function useCaptureDetailApi(override?: CaptureDetailApi) {
  const client = useBackendClient();
  return useMemo(() => override ?? createCaptureDetailApi(client), [override, client]);
}
// A concrete locally-created snapshot is eligible for immediate insertion. An
// event without one only signals new content; it never changes reading order.
export const captureCreatedEvent = 'dontskb:capture-created';
export function notifyCaptureCreated(capture?: Capture) {
  window.dispatchEvent(new CustomEvent(captureCreatedEvent, { detail: capture }));
}
