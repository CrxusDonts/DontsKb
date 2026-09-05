import { createApiClient, type components } from '@dontskb/api-client';

export type AssetMetadata = components['schemas']['AssetResponseDto'];

export interface AssetApi {
  upload(file: File, signal?: AbortSignal): Promise<AssetMetadata>;
}

type ApiClient = ReturnType<typeof createApiClient>;

function requestError(error: unknown): Error {
  if (
    typeof error === 'object'
    && error !== null
    && 'detail' in error
    && typeof error.detail === 'string'
  ) {
    return new Error(error.detail);
  }
  return new Error('文件上传失败，请重试。');
}

export function createAssetApi(apiClient: ApiClient): AssetApi {
  return {
    async upload(file, signal) {
      const { data, error } = await apiClient.POST('/api/v1/assets', {
        body: { file: file as unknown as string },
        bodySerializer() {
          const form = new FormData();
          form.append('file', file, file.name);
          return form;
        },
        ...(signal === undefined ? {} : { signal }),
      });
      if (data === undefined) {
        throw requestError(error);
      }
      return data;
    },
  };
}
