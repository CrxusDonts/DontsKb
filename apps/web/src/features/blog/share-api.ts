import { BackendApiError, type BackendComponents, backendData, createBackendClient } from '@dontskb/api-client';
import { getPlatform } from '../../platform/runtime';

type Schemas = BackendComponents['schemas'];

export type ShareExpirationPolicy = Schemas['ShareExpirationPolicy'];
export type DocumentShareView = Schemas['DocumentShareView'];
export type DocumentShareItem = Schemas['DocumentShareItem'];
export type UpsertDocumentShareInput = Schemas['UpsertDocumentShareRequest'];

export const documentSharesQueryKey = ['document-shares'] as const;
export const documentShareQueryKey = (documentId: string) => ['document-share', documentId] as const;

export class ShareApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    detail: string,
  ) {
    super(detail);
  }
}

export function isShareLive(share: Pick<DocumentShareView, 'enabled' | 'expired'> | null | undefined): boolean {
  return Boolean(share && share.enabled && !share.expired);
}

export function resolveShareUrl(share: Pick<DocumentShareView, 'token' | 'url'>): string {
  if (
    getPlatform().kind === 'web' &&
    typeof location !== 'undefined' &&
    (location.protocol === 'http:' || location.protocol === 'https:')
  ) {
    return `${location.origin}/s/${share.token}`;
  }
  return share.url;
}

export function createShareApi(api: ReturnType<typeof createBackendClient>) {
  const read = async <T>(request: Promise<{ data?: T; error?: unknown; response: Response }>) => {
    try {
      return backendData(await request);
    } catch (error) {
      if (error instanceof BackendApiError) {
        throw new ShareApiError(error.status, error.code, error.desc);
      }
      throw error;
    }
  };

  return {
    list(signal?: AbortSignal): Promise<DocumentShareItem[]> {
      return read(api.GET('/api/v1/shares', signal ? { signal } : {}));
    },
    get(documentId: string, signal?: AbortSignal): Promise<DocumentShareView | null> {
      return read(
        api.GET('/api/v1/shares/documents/{documentId}', {
          params: { path: { documentId } },
          ...(signal ? { signal } : {}),
        }),
      );
    },
    upsert(documentId: string, body: UpsertDocumentShareInput): Promise<DocumentShareView> {
      return read(
        api.PUT('/api/v1/shares/documents/{documentId}', {
          params: { path: { documentId } },
          body,
        }),
      );
    },
    rotate(documentId: string, baseRevision: number): Promise<DocumentShareView> {
      return read(
        api.POST('/api/v1/shares/documents/{documentId}/rotate', {
          params: { path: { documentId } },
          body: { baseRevision },
        }),
      );
    },
    async remove(documentId: string): Promise<void> {
      await read(
        api.DELETE('/api/v1/shares/documents/{documentId}', {
          params: { path: { documentId } },
        }),
      );
    },
  };
}

export type ShareApi = ReturnType<typeof createShareApi>;
