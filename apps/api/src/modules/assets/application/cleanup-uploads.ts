import type { AssetUploadRepository } from '../domain/asset-upload';

export const UPLOAD_CLEANUP_GRACE_MS = 60_000;
export const UPLOAD_CLEANUP_BATCH_SIZE = 100;

type CleanupUploads = Pick<AssetUploadRepository, 'claimCleanup' | 'finishCleanup' | 'previewExpired'>;

export function parseCleanupArguments(arguments_: string[]): boolean {
  if (arguments_.length === 0 || (arguments_.length === 1 && arguments_[0] === '--dry-run')) return false;
  if (arguments_.length === 1 && arguments_[0] === '--execute') return true;
  throw new Error('Usage: cleanup-uploads [--dry-run | --execute]');
}

export async function cleanupUploads({
  uploads,
  remove,
  execute,
  now = new Date(),
}: {
  uploads: CleanupUploads;
  remove: (key: string) => Promise<void>;
  execute: boolean;
  now?: Date;
}) {
  const cutoff = new Date(now.getTime() - UPLOAD_CLEANUP_GRACE_MS);
  if (!execute)
    return {
      mode: 'dry-run',
      count: await uploads.previewExpired(cutoff),
      failed: 0,
      limit: UPLOAD_CLEANUP_BATCH_SIZE,
    };
  let count = 0;
  let failed = 0;
  // Claim just before each request, so a slow earlier DELETE cannot expire queued leases.
  for (let i = 0; i < UPLOAD_CLEANUP_BATCH_SIZE; i++) {
    const claim = await uploads.claimCleanup(cutoff);
    if (!claim) break;
    let succeeded = false;
    try {
      await remove(claim.upload.storageKey);
      succeeded = true;
    } catch {
      /* durable retry below */
    }
    try {
      if ((await uploads.finishCleanup(claim, succeeded)) && succeeded) count++;
      else failed++;
    } catch {
      failed++;
    } // Unknown DB result retains the terminal claim for recovery.
  }
  return { mode: 'execute', count, failed, limit: UPLOAD_CLEANUP_BATCH_SIZE };
}
