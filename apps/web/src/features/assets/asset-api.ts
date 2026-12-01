import { type BackendComponents, createBackendClient, uploadBackendAsset } from '@dontskb/api-client';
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
  operationId?: string;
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
      const metadata = await uploadBackendAsset(
        apiClient,
        {
          fileName: file.name,
          contentType: file.type || 'application/octet-stream',
          bytes: file,
        },
        { ...uploadOptions, signal },
      );
      return editorAsset(metadata);
    },
  };
}
