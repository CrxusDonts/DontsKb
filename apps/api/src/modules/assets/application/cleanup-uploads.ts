import type { AssetUploadRepository } from '../domain/asset-upload';

export const UPLOAD_CLEANUP_GRACE_MS = 60_000;
export const UPLOAD_CLEANUP_BATCH_SIZE = 100;

type CleanupUploads = Pick<AssetUploadRepository, 'cleanupExpired'> & {
  previewExpired(cutoff: Date): Promise<number>;
};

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
  // Execution reselects and locks in the repository; preview is never an execution plan.
  const count = execute ? await uploads.cleanupExpired(cutoff, remove) : await uploads.previewExpired(cutoff);
  return { mode: execute ? 'execute' : 'dry-run', count, limit: UPLOAD_CLEANUP_BATCH_SIZE };
}
