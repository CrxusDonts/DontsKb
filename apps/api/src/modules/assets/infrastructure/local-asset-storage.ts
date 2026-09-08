import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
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

  async remove(key: string): Promise<void> {
    await rm(this.pathFor(key), { force: true });
  }

  private pathFor(key: string): string {
    if (!isAssetStorageKey(key)) throw new Error('Invalid asset storage key.');
    return join(this.root, key);
  }
}
