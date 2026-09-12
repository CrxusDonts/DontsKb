import type { ActorContext } from '@dontskb/shared';
import type { Asset } from './asset';

export type AssetUpload = Readonly<
  Pick<Asset, 'id' | 'workspaceId' | 'uploadedBy' | 'filename' | 'mimeType' | 'storageKey' | 'createdAt'> & {
    expectedSize: number;
    expiresAt: Date;
  }
>;

export interface AssetUploadRepository {
  create(upload: AssetUpload): Promise<void>;
  /** Serialize activation and cleanup on the intent; commit asset insertion and state together. */
  complete(actor: ActorContext, id: string, activate: (upload: AssetUpload) => Promise<Asset>): Promise<Asset>;
  /** Lock only pending, expired intents; retain intent on any failure so deletion can retry. */
  cleanupExpired(cutoff: Date, remove: (storageKey: string) => Promise<void>): Promise<number>;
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
