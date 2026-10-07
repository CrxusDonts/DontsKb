import { randomUUID } from 'node:crypto';
import type { ActorContext } from '@dontskb/shared';
import { AssetNotFoundError, InvalidAssetContentError, type Asset } from '../../src/modules/assets/domain/asset';
import {
  AssetStorageError,
  type AssetUpload,
  type AssetUploadRepository,
  type CompletionClaim,
  type UploadClaim,
} from '../../src/modules/assets/domain/asset-upload';

/** Explicit test adapter; production always uses the persistent repository. */
export class MemoryAssetUploads implements AssetUploadRepository {
  readonly pending = new Map<string, AssetUpload>();
  private readonly claims = new Map<string, string>();
  private readonly completed = new Map<string, Asset>();
  private readonly cleaning = new Set<string>();
  private readonly due = new Map<string, number>();
  constructor(
    private readonly assets: { save(asset: Asset): Promise<void> },
    private readonly now = () => new Date(),
  ) {}
  async create(upload: AssetUpload) {
    this.pending.set(upload.id, upload);
  }
  async claimCompletion(actor: ActorContext, id: string): Promise<CompletionClaim> {
    const upload = this.pending.get(id);
    if (
      !upload ||
      upload.workspaceId !== actor.workspaceId ||
      upload.uploadedBy !== actor.userId ||
      this.cleaning.has(id)
    )
      throw new AssetNotFoundError(id);
    const asset = this.completed.get(id);
    if (asset) return { kind: 'completed', asset };
    if (upload.expiresAt <= this.now()) throw new InvalidAssetContentError('Upload has expired.');
    if (this.claims.has(id)) return { kind: 'busy' };
    const token = randomUUID();
    this.claims.set(id, token);
    return { kind: 'claimed', claim: { upload, token } };
  }
  async activate(_actor: ActorContext, claim: UploadClaim, asset: Asset) {
    if (this.claims.get(asset.id) !== claim.token || this.cleaning.has(asset.id)) throw new AssetStorageError();
    await this.assets.save(asset);
    this.completed.set(asset.id, asset);
    this.claims.delete(asset.id);
    return asset;
  }
  async releaseCompletion(_actor: ActorContext, claim: UploadClaim) {
    if (this.claims.get(claim.upload.id) === claim.token && !this.cleaning.has(claim.upload.id))
      this.claims.delete(claim.upload.id);
  }
  private eligible(cutoff: Date) {
    return [...this.pending.values()].filter(
      u =>
        !this.completed.has(u.id) &&
        !this.claims.has(u.id) &&
        u.expiresAt <= cutoff &&
        (this.due.get(u.id) ?? 0) <= this.now().getTime(),
    );
  }
  async previewExpired(cutoff: Date) {
    return this.eligible(cutoff).slice(0, 100).length;
  }
  async claimCleanup(cutoff: Date) {
    const upload = this.eligible(cutoff)[0];
    if (!upload) return null;
    const token = randomUUID();
    this.cleaning.add(upload.id);
    this.claims.set(upload.id, token);
    return { upload, token };
  }
  async finishCleanup(claim: UploadClaim, succeeded: boolean) {
    if (this.claims.get(claim.upload.id) !== claim.token) return false;
    this.claims.delete(claim.upload.id);
    this.due.set(claim.upload.id, this.now().getTime() + (succeeded ? 86400_000 : 60_000));
    return true;
  }
}
