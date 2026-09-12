export type AssetCleanupResult = { candidates: number; deleted: number; failed: number; blocked: number };
export interface AssetCleanupRepository {
  run(
    cutoff: Date,
    limit: number,
    execute: boolean,
    remove: (key: string) => Promise<void>,
  ): Promise<AssetCleanupResult>;
}
export function parseAssetCleanupArguments(args: string[]): boolean {
  if (args.length === 0 || (args.length === 1 && args[0] === '--dry-run')) return false;
  if (args.length === 1 && args[0] === '--execute') return true;
  throw new Error('Usage: cleanup-assets [--dry-run | --execute]');
}
export async function cleanupAssets({
  repository,
  remove,
  execute = false,
  now = new Date(),
}: {
  repository: AssetCleanupRepository;
  remove: (key: string) => Promise<void>;
  execute?: boolean;
  now?: Date;
}) {
  const result = await repository.run(new Date(now.getTime() - 24 * 60 * 60 * 1000), 100, execute, remove);
  return { ...result, mode: execute ? 'execute' : 'dry-run', limit: 100 };
}
