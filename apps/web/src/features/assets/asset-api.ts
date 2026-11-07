import { type BackendComponents, backendData, createBackendClient } from '@dontskb/api-client';
import { assetAccess, type createAssetAccess } from './asset-access';

/** Editor-facing resource metadata; names intentionally match the native Tiptap asset attributes. */
export interface AssetMetadata {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  sha256: string;
  createdAt: string;
}
export interface AssetUploadOptions {
  resumeAssetId?: string;
  onUploadStarted?: (assetId: string) => Promise<void>;
}
export interface AssetApi {
  upload(file: File, signal?: AbortSignal, options?: AssetUploadOptions): Promise<AssetMetadata>;
}
export function editorAsset(asset: BackendComponents['schemas']['Asset']): AssetMetadata {
  return {
    id: asset.id,
    filename: asset.fileName,
    mimeType: asset.contentType,
    size: asset.size,
    sha256: asset.sha256,
    createdAt: asset.createdAt,
  };
}
export function createAssetApi(
  apiClient: ReturnType<typeof createBackendClient>,
  options: { access?: Pick<ReturnType<typeof createAssetAccess>, 'scope'> } = {},
): AssetApi {
  const access = options.access ?? assetAccess;
  return {
    async upload(file, callerSignal, uploadOptions) {
      const signal = access.scope(callerSignal);
      signal.throwIfAborted();
      if (uploadOptions?.resumeAssetId) {
        const existing = await apiClient.GET('/api/v1/assets/{id}', {
          params: { path: { id: uploadOptions.resumeAssetId } },
          signal,
        });
        if (existing.response.status !== 404) {
          const metadata = backendData(existing);
          const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()));
          const hash = Array.from(digest, value => value.toString(16).padStart(2, '0')).join('');
          if (metadata.fileName !== file.name || metadata.size !== file.size || metadata.sha256 !== hash)
            throw new Error('已记录附件与当前文件不一致，请保留本机文件并重新上传。');
          signal.throwIfAborted();
          return editorAsset(metadata);
        }
      }
      const form = new FormData();
      form.append('file', file, file.name);
      const result = await apiClient.POST('/api/v1/assets', { body: { file: '' }, bodySerializer: () => form, signal });
      const metadata = backendData(result);
      signal.throwIfAborted();
      // A durable upload ID exists only after the actual server upload succeeds.
      await uploadOptions?.onUploadStarted?.(metadata.id);
      signal.throwIfAborted();
      return editorAsset(metadata);
    },
  };
}
