import type { ActorContext } from '@dontskb/shared';
import type { Asset } from './asset';

export type AssetUpload = Readonly<
  Pick<Asset, 'id' | 'workspaceId' | 'uploadedBy' | 'filename' | 'mimeType' | 'storageKey' | 'createdAt'> & {
    expectedSize: number;
    expiresAt: Date;
  }
>;

export const UPLOAD_CLAIM_MS = 120_000;
export type UploadClaim = { upload: AssetUpload; token: string };
export type CompletionClaim =
  | { kind: 'completed'; asset: Asset }
  | { kind: 'claimed'; claim: UploadClaim }
  | { kind: 'busy' };

export interface AssetUploadRepository {
  create(upload: AssetUpload): Promise<void>;
  claimCompletion(actor: ActorContext, id: string): Promise<CompletionClaim>;
  activate(actor: ActorContext, claim: UploadClaim, asset: Asset): Promise<Asset>;
  releaseCompletion(actor: ActorContext, claim: UploadClaim): Promise<void>;
  previewExpired(cutoff: Date): Promise<number>;
  claimCleanup(cutoff: Date): Promise<UploadClaim | null>;
  finishCleanup(claim: UploadClaim, succeeded: boolean): Promise<boolean>;
}

export class DirectUploadUnavailableError extends Error {
  constructor() {
    super('Direct uploads are unavailable for this storage driver.');
  }
}

export class AssetStorageError extends Error {
  constructor() {
    super('Asset storage is temporarily unavailable.');
  }
}
