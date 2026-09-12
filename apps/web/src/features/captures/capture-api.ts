import type { components, createApiClient } from '@dontskb/api-client';
import { useMemo } from 'react';
import { useApiClient } from '../../app/providers';

export type Capture = components['schemas']['CaptureDetailDto'];
export type CapturePage = components['schemas']['CapturePageDto'];
export interface CaptureFilters {
  query?: string;
  kind?: Capture['kind'];
  source?: Capture['source'];
  trashed?: boolean;
}
export interface CaptureApi {
  list(options: CaptureFilters & { cursor?: string; limit: number }, signal?: AbortSignal): Promise<CapturePage>;
}
export const captureKeys = {
  root: ['captures'] as const,
  list: (filters: CaptureFilters) =>
    [
      'captures',
      'list',
      {
        query: filters.query?.trim() ?? '',
        kind: filters.kind ?? null,
        source: filters.source ?? null,
        trashed: filters.trashed ?? false,
      },
    ] as const,
  detail: (id: string) => ['captures', 'detail', id] as const,
};
export function createCaptureApi(client: ReturnType<typeof createApiClient>): CaptureApi {
  return {
    async list(options, signal) {
      const { data, error } = await client.GET('/api/v1/captures', {
        params: { query: options },
        ...(signal === undefined ? {} : { signal }),
      });
      if (data === undefined) {
        throw new Error(
          typeof error === 'object' && error !== null && 'detail' in error && typeof error.detail === 'string'
            ? error.detail
            : '无法加载收集箱，请重试。',
        );
      }
      return data;
    },
  };
}
export function useCaptureApi(override?: CaptureApi) {
  const client = useApiClient();
  return useMemo(() => override ?? createCaptureApi(client), [override, client]);
}
// A concrete locally-created snapshot is eligible for immediate insertion. An
// event without one only signals new content; it never changes reading order.
export const captureCreatedEvent = 'dontskb:capture-created';
export function notifyCaptureCreated(capture?: Capture) {
  window.dispatchEvent(new CustomEvent(captureCreatedEvent, { detail: capture }));
}

export type CaptureCreateInput = components['schemas']['CreateCaptureDto'];
export type CaptureReceipt = components['schemas']['CaptureReceiptDto'];
export interface CaptureWriterApi {
  create(input: CaptureCreateInput): Promise<CaptureReceipt>;
  get(id: string): Promise<Capture>;
}
export class CaptureRejectedError extends Error {}
export class UnknownOutcomeError extends Error {
  constructor() {
    super('尚未确认保存结果。内容已留在本机，请重试保存以确认结果。');
  }
}
export function createCaptureWriterApi(client: ReturnType<typeof createApiClient>): CaptureWriterApi {
  return {
    async create(input) {
      try {
        const { data, error, response } = await client.POST('/api/v1/captures', { body: input });
        if (!data && [400, 401, 403, 413, 422].includes(response.status))
          throw new CaptureRejectedError(
            typeof error === 'object' && error !== null && 'detail' in error && typeof error.detail === 'string'
              ? error.detail
              : '保存被拒绝，请检查内容或重新登录后重试。',
          );
        if (!data) throw new UnknownOutcomeError();
        return data;
      } catch (error) {
        if (error instanceof CaptureRejectedError) throw error;
        throw new UnknownOutcomeError();
      }
    },
    async get(id) {
      const { data } = await client.GET('/api/v1/captures/{id}', { params: { path: { id } } });
      if (!data) throw new Error('卡片已保存，列表稍后更新。');
      return data;
    },
  };
}
