import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { LocalAssetStorage } from '../../../../../src/modules/assets/infrastructure/local-asset-storage';

describe('LocalAssetStorage', () => {
  const temporaryDirectories: string[] = [];

  afterEach(async () => {
    await Promise.all(temporaryDirectories.splice(0).map(directory => rm(directory, { recursive: true, force: true })));
  });

  it('persists and reads exact binary bytes beneath the configured root', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'dontskb-assets-'));
    temporaryDirectories.push(directory);
    const storage = new LocalAssetStorage(directory);
    const key =
      'workspaces/00000000-0000-4000-8000-000000000002/assets/2026/09/07/00000000-0000-4000-8000-000000000011/original.txt';
    const bytes = Uint8Array.from([0, 1, 2, 254, 255]);

    await storage.put(key, bytes);

    await expect(storage.read(key)).resolves.toEqual(bytes);
    const streamed: number[] = [];
    for await (const chunk of await storage.stream(key)) streamed.push(...chunk);
    expect(streamed).toEqual([0, 1, 2, 254, 255]);
    await expect(storage.put(key, Uint8Array.of(9))).rejects.toThrow();
    await expect(storage.read(key)).resolves.toEqual(bytes);
    await expect(readFile(join(directory, key))).resolves.toEqual(Buffer.from(bytes));
    await storage.remove(key);
    await expect(storage.read(key)).rejects.toThrow();
    await expect(storage.remove(key)).resolves.toBeUndefined();
    await expect(storage.remove('../outside')).rejects.toThrow(/storage key/i);
  });

  it('rejects keys that could escape the configured root', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'dontskb-assets-'));
    temporaryDirectories.push(directory);
    const storage = new LocalAssetStorage(directory);

    await expect(storage.put('../../../../../src/modules/assets/outside', Uint8Array.of(1))).rejects.toThrow(
      /storage key/i,
    );
  });
});
