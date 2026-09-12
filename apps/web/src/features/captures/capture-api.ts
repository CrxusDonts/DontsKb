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
