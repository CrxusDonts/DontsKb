import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import type { AssetStorage } from '../domain/asset-storage';

const storageKeyPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class LocalAssetStorage implements AssetStorage {
  private readonly root: string;

  constructor(root: string) {
    this.root = resolve(root);
  }

  async put(key: string, bytes: Uint8Array): Promise<void> {
    const path = this.pathFor(key);
    await mkdir(this.root, { recursive: true });
    await writeFile(path, bytes, { flag: 'wx' });
  }

  async read(key: string): Promise<Uint8Array> {
    return Uint8Array.from(await readFile(this.pathFor(key)));
  }

  private pathFor(key: string): string {
    if (!storageKeyPattern.test(key)) throw new Error('Invalid asset storage key.');
    return join(this.root, key);
  }
}
