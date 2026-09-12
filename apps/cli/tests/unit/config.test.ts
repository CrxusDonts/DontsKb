import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig, mutateConfig } from '../../src/config.js';
import { resolveLayout } from '../../src/paths.js';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'kb-cli-config-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('config mutations', () => {
  it('serializes concurrent read-modify-write updates', async () => {
    const layout = resolveLayout(dir);
    await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        mutateConfig(layout, async config => {
          await new Promise(resolve => setTimeout(resolve, index % 3));
          config.profiles[`profile-${index}`] = { baseUrl: `https://${index}.example.test` };
        }),
      ),
    );
    const config = await loadConfig(layout);
    expect(Object.keys(config.profiles).sort()).toEqual(
      Array.from({ length: 12 }, (_, index) => `profile-${index}`).sort(),
    );
  });
});
