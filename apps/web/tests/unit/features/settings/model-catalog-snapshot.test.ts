import { expect, it, vi } from 'vitest';
import { readAllModelCatalog } from '../../../../src/features/settings/model-catalog-snapshot';
import type { ModelProfilesApi } from '../../../../src/features/settings/model-profiles-api';

const page = { revision: 2, defaultSource: null, defaultProfileId: null, items: [], nextCursor: null };

it('retries when provider and model revisions differ', async () => {
  const api = {
    list: vi.fn().mockResolvedValue(page),
    listProviders: vi
      .fn()
      .mockResolvedValueOnce({ revision: 1, items: [] })
      .mockResolvedValue({ revision: 2, items: [] }),
  } as unknown as ModelProfilesApi;
  const result = await readAllModelCatalog(api);
  expect(result.revision).toBe(2);
  expect(api.listProviders).toHaveBeenCalledTimes(2);
});

it('restarts both directories when a later page has a different revision', async () => {
  const api = {
    list: vi
      .fn()
      .mockResolvedValueOnce({ ...page, nextCursor: 'old' })
      .mockResolvedValueOnce({ ...page, revision: 3 })
      .mockResolvedValue(page),
    listProviders: vi.fn().mockResolvedValue({ revision: 2, items: [] }),
  } as unknown as ModelProfilesApi;
  expect((await readAllModelCatalog(api)).revision).toBe(2);
  expect(api.list).toHaveBeenNthCalledWith(2, 'old', undefined);
  expect(api.list).toHaveBeenNthCalledWith(3, undefined, undefined);
  expect(api.listProviders).toHaveBeenCalledTimes(2);
});

it('stops after bounded retries when revisions never agree', async () => {
  const api = {
    list: vi.fn().mockResolvedValue(page),
    listProviders: vi.fn().mockResolvedValue({ revision: 1, items: [] }),
  } as unknown as ModelProfilesApi;
  await expect(readAllModelCatalog(api)).rejects.toThrow('模型目录已变化');
  expect(api.list).toHaveBeenCalledTimes(3);
});
