import { expect, it } from 'vitest';
import { blogCoverFile } from '../../../../src/features/blog/blog-cover-file';

it('detects the supported cover formats from bytes and only sends the basename', async () => {
  const formats = [
    [Buffer.from('89504e470d0a1a0a', 'hex'), 'image/png'],
    [Buffer.from('ffd8ffe0', 'hex'), 'image/jpeg'],
    [Buffer.from('GIF89a'), 'image/gif'],
    [Buffer.from('RIFF0000WEBP'), 'image/webp'],
    [Buffer.from('00000018667479706d69663100000000617669666d696631', 'hex'), 'image/avif'],
  ] as const;
  for (const [bytes, type] of formats) {
    const result = await blogCoverFile(new File([Uint8Array.from(bytes)], '/private/album/cover'));
    expect([result.name, result.type]).toEqual(['cover', type]);
  }
});
it('rejects empty, oversized, forged and mismatched covers', async () => {
  for (const file of [
    new File([], 'empty.png'),
    new File([new Uint8Array(6291457)], 'large.png'),
    new File(['<svg/>'], 'fake.png', { type: 'image/png' }),
    new File(['GIF89a'], 'fake.png', { type: 'image/png' }),
  ]) {
    await expect(blogCoverFile(file)).rejects.toThrow();
  }
});
