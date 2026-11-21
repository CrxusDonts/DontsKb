import { describe, expect, it } from 'vitest';
import { formatAssetSize, formatSkillBytes } from '../../../src/ui/format-bytes';

describe('format-bytes', () => {
  it('formats asset sizes in decimal-rounded KB / MB', () => {
    expect(formatAssetSize(512)).toBe('512 B');
    expect(formatAssetSize(4096)).toBe('4 KB');
    expect(formatAssetSize(2 * 1024 * 1024)).toBe('2.0 MB');
    expect(formatAssetSize(12 * 1024 * 1024)).toBe('12 MB');
  });

  it('formats skill package sizes in B / KiB / MiB without trailing .0', () => {
    expect(formatSkillBytes(512)).toBe('512 B');
    expect(formatSkillBytes(1536)).toBe('1.5 KiB');
    expect(formatSkillBytes(2048)).toBe('2 KiB');
    expect(formatSkillBytes(5_857_477)).toBe('5.6 MiB');
  });
});
