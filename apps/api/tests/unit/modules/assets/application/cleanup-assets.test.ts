import { expect, it, vi } from 'vitest';
import {
  cleanupAssets,
  parseAssetCleanupArguments,
} from '../../../../../src/modules/assets/application/cleanup-assets';

it('defaults to preview and applies a 24 hour grace and 100 item bound', async () => {
  const run = vi.fn().mockResolvedValue({ candidates: 1, deleted: 0, failed: 0, blocked: 0 });
  const remove = vi.fn();
  await cleanupAssets({ repository: { run }, remove, now: new Date('2026-09-09T12:00:00Z') });
  expect(run).toHaveBeenCalledWith(new Date('2026-09-08T12:00:00Z'), 100, false, remove);
  expect(parseAssetCleanupArguments([])).toBe(false);
  expect(parseAssetCleanupArguments(['--execute'])).toBe(true);
  expect(() => parseAssetCleanupArguments(['--execute', '--dry-run'])).toThrow();
});
