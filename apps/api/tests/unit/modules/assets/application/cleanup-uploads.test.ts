import { describe, expect, it, vi } from 'vitest';
import { cleanupUploads, parseCleanupArguments } from '../../../../../src/modules/assets/application/cleanup-uploads';
import type { UploadClaim } from '../../../../../src/modules/assets/domain/asset-upload';

describe('explicit upload cleanup', () => {
  it('previews without mutations and continues after failed deletion', async () => {
    const claims = ['failed-key', 'successful-key'].map(
      storageKey => ({ token: storageKey, upload: { storageKey } }) as UploadClaim,
    );
    const claimCleanup = vi.fn(async () => claims.shift() ?? null);
    const finishCleanup = vi.fn(async () => true);
    const previewExpired = vi.fn(async () => 2);
    const remove = vi.fn(async (key: string) => {
      if (key === 'failed-key') throw new Error('offline');
    });
    const uploads = { previewExpired, claimCleanup, finishCleanup };
    expect(await cleanupUploads({ uploads, remove, execute: false })).toEqual({
      mode: 'dry-run',
      count: 2,
      failed: 0,
      limit: 100,
    });
    expect(claimCleanup).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(await cleanupUploads({ uploads, remove, execute: true })).toEqual({
      mode: 'execute',
      count: 1,
      failed: 1,
      limit: 100,
    });
    expect(remove.mock.calls.map(([key]) => key)).toEqual(['failed-key', 'successful-key']);
    expect(finishCleanup.mock.calls).toHaveLength(2);
  });
  it('bounds an endless candidate backlog to one hundred attempts', async () => {
    let removed = 0;
    const uploads = {
      previewExpired: async () => 100,
      claimCleanup: async () => ({ upload: { storageKey: 'key' }, token: 'token' }) as UploadClaim,
      finishCleanup: async () => true,
    };
    const result = await cleanupUploads({
      uploads,
      remove: async () => {
        removed++;
      },
      execute: true,
    });
    expect(removed).toBe(100);
    expect(result.count).toBe(100);
  });
  it('requires a deliberate execute flag and rejects unexpected options', () => {
    expect(parseCleanupArguments([])).toBe(false);
    expect(parseCleanupArguments(['--dry-run'])).toBe(false);
    expect(parseCleanupArguments(['--execute'])).toBe(true);
    expect(() => parseCleanupArguments(['--execute', '--dry-run'])).toThrow();
    expect(() => parseCleanupArguments(['--force'])).toThrow();
  });
});
