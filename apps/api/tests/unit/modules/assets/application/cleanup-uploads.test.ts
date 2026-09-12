import { describe, expect, it, vi } from 'vitest';
import { cleanupUploads, parseCleanupArguments } from '../../../../../src/modules/assets/application/cleanup-uploads';

describe('explicit upload cleanup', () => {
  it('defaults to a readonly preview; execute independently reselects through locked repository', async () => {
    const now = new Date('2026-09-06T12:00:00Z');
    const previewExpired = vi.fn().mockResolvedValue(2);
    const cleanupExpired = vi.fn().mockImplementation(async (_cutoff, remove) => {
      await remove('exact-recorded-key');
      return 1;
    });
    const remove = vi.fn();
    const uploads = { previewExpired, cleanupExpired };
    expect(await cleanupUploads({ uploads, remove, now, execute: false })).toEqual({
      mode: 'dry-run',
      count: 2,
      limit: 100,
    });
    expect(cleanupExpired).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(previewExpired).toHaveBeenCalledWith(new Date(now.getTime() - 60_000));
    expect(await cleanupUploads({ uploads, remove, now, execute: true })).toEqual({
      mode: 'execute',
      count: 1,
      limit: 100,
    });
    expect(previewExpired).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledExactlyOnceWith('exact-recorded-key');
  });
  it('requires a deliberate execute flag and rejects unexpected options', () => {
    expect(parseCleanupArguments([])).toBe(false);
    expect(parseCleanupArguments(['--dry-run'])).toBe(false);
    expect(parseCleanupArguments(['--execute'])).toBe(true);
    expect(() => parseCleanupArguments(['--execute', '--dry-run'])).toThrow();
    expect(() => parseCleanupArguments(['--force'])).toThrow();
  });
});
