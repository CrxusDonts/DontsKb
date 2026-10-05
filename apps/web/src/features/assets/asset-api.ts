import { type components, createApiClient } from '@dontskb/api-client';
import { getPlatform } from '../../platform/runtime';
import { assetAccess, type createAssetAccess } from './asset-access';

export type AssetMetadata = components['schemas']['AssetResponseDto'];

export interface AssetUploadOptions {
  resumeAssetId?: string;
  onUploadStarted?: (assetId: string) => Promise<void>;
}
export interface AssetApi {
  upload(file: File, signal?: AbortSignal, options?: AssetUploadOptions): Promise<AssetMetadata>;
}

type ApiClient = ReturnType<typeof createApiClient>;

class UploadProblem extends Error {}

function requestError(error: unknown): Error {
  if (typeof error === 'object' && error !== null && 'detail' in error && typeof error.detail === 'string') {
    return new UploadProblem(error.detail);
  }
  return new Error('文件上传失败，请重试。');
}

export function createAssetApi(
  apiClient: ApiClient,
  options: {
    fetch?: typeof fetch;
    access?: ReturnType<typeof createAssetAccess>;
  } = {},
): AssetApi {
  const access = options.access ?? assetAccess;
  const rawFetch: typeof fetch = options.fetch ?? ((input, init) => getPlatform().fetch(input, init));

  const uploadMultipart = async (file: File, signal: AbortSignal): Promise<AssetMetadata> => {
    const { data, error } = await apiClient.POST('/api/v1/assets', {
      body: { file: file as unknown as string },
      bodySerializer() {
        const form = new FormData();
        form.append('file', file, file.name);
        return form;
      },
      signal,
    });
    signal.throwIfAborted();
    if (data === undefined) {
      throw requestError(error);
    }
    return data;
  };
  return {
    async upload(file, callerSignal, uploadOptions) {
      const signal = access.scope(callerSignal);
      try {
        if (uploadOptions?.resumeAssetId) {
          const { data, error, response } = await apiClient.POST('/api/v1/assets/uploads/{id}/complete', {
            params: { path: { id: uploadOptions.resumeAssetId } },
            signal,
          });
          signal.throwIfAborted();
          if (data !== undefined) return data;
          if (response.status !== 400 && response.status !== 404) throw requestError(error);
        }
        if (await access.capability(apiClient, signal)) {
          signal.throwIfAborted();
          const { data: grant, error: grantError } = await apiClient.POST('/api/v1/assets/uploads', {
            body: { filename: file.name, mimeType: file.type || 'application/octet-stream', size: file.size },
            signal,
          });
          signal.throwIfAborted();
          if (grant === undefined) throw requestError(grantError);
          await uploadOptions?.onUploadStarted?.(grant.assetId);
          signal.throwIfAborted();
          const headers = new Headers(grant.headers);
          // Fail closed rather than forwarding unexpected application credentials.
          if (headers.has('authorization') || headers.has('cookie')) throw new Error();
          const url = new URL(grant.uploadUrl);
          if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error();
          let response: Response;
          try {
            response = await rawFetch(url.href, {
              method: grant.method,
              headers,
              body: file,
              signal,
              credentials: 'omit',
              redirect: 'error',
            });
          } catch (error) {
            signal.throwIfAborted();
            if (file.type !== 'text/html' || !(error instanceof TypeError)) throw error;
            // A CORS/network failure can hide a successful PUT. Confirm it before
            // using the authenticated upload route on buckets with older CORS rules.
            const {
              data,
              error: completionError,
              response: verification,
            } = await apiClient.POST('/api/v1/assets/uploads/{id}/complete', {
              params: { path: { id: grant.assetId } },
              signal,
            });
            signal.throwIfAborted();
            if (data !== undefined) return data;
            if (verification.status !== 400 && verification.status !== 404) throw requestError(completionError);
            return await uploadMultipart(file, signal);
          }
          signal.throwIfAborted();
          void response.body?.cancel().catch(() => {});
          if (!response.ok && response.status !== 412) throw new Error();
          const { data, error } = await apiClient.POST('/api/v1/assets/uploads/{id}/complete', {
            params: { path: { id: grant.assetId } },
            signal,
          });
          signal.throwIfAborted();
          if (data === undefined) throw requestError(error);
          return data;
        }
        signal.throwIfAborted();
        return await uploadMultipart(file, signal);
      } catch (error) {
        signal.throwIfAborted();
        if (error instanceof UploadProblem) throw error;
        throw new Error('文件上传失败，请重试。');
      }
    },
  };
}
