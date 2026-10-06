import { createReadStream } from 'node:fs';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import type { AssetStorage } from '../domain/asset-storage';

import { isAssetStorageKey } from '../domain/asset-storage-key';

export class LocalAssetStorage implements AssetStorage {
  private readonly root: string;

  constructor(root: string) {
    this.root = resolve(root);
  }

  async put(key: string, bytes: Uint8Array): Promise<void> {
    const path = this.pathFor(key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, bytes, { flag: 'wx' });
  }

  async read(key: string): Promise<Uint8Array> {
    return Uint8Array.from(await readFile(this.pathFor(key)));
  }

  async stream(key: string): Promise<AsyncIterable<Uint8Array>> {
    const path = this.pathFor(key);
    const info = await stat(path);
    if (!info.isFile() || info.size > 20 * 1024 * 1024) throw new Error('Asset unavailable.');
    return (async function* () {
      let size = 0;
      try {
        for await (const chunk of createReadStream(path)) {
          size += chunk.length;
          if (size > 20 * 1024 * 1024) throw new Error('Asset unavailable.');
          yield new Uint8Array(chunk);
        }
      } catch {
        throw new Error('Asset unavailable.');
      }
    })();
  }

  async remove(key: string): Promise<void> {
    await rm(this.pathFor(key), { force: true });
  }

  private pathFor(key: string): string {
    if (!isAssetStorageKey(key)) throw new Error('Invalid asset storage key.');
    return join(this.root, key);
  }
}
