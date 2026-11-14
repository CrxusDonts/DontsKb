import { QueryClient } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import { createPage } from '../../../../src/features/documents/creation/use-create-page';
import { PageCreation } from '../../../../src/features/documents/creation/page-creation';

it('retries navigation using confirmed creation receipt after remount', async () => {
  const key = `navigation-${crypto.randomUUID()}`;
  const api = { createDocument: vi.fn().mockResolvedValue({ id: 'created' }) };
  const navigate = vi.fn().mockRejectedValueOnce(new Error('navigation failed')).mockResolvedValue(undefined);
  const options = { api, queryClient: new QueryClient(), parentId: null, navigate };
  await expect(createPage({ ...options, intent: new PageCreation(key) })).rejects.toThrow('navigation failed');
  await createPage({ ...options, intent: new PageCreation(key) });
  expect(api.createDocument).toHaveBeenCalledTimes(1);
  expect(navigate).toHaveBeenCalledTimes(2);
});

it('retries receipt cleanup without creating another page', async () => {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: vi
      .fn()
      .mockImplementationOnce(() => {
        throw new Error('cleanup failed');
      })
      .mockImplementation((key: string) => data.delete(key)),
  };
  const api = { createDocument: vi.fn().mockResolvedValue({ id: 'created' }) };
  const options = {
    api,
    queryClient: new QueryClient(),
    parentId: null,
    navigate: vi.fn().mockResolvedValue(undefined),
  };
  await expect(createPage({ ...options, intent: new PageCreation('cleanup', storage) })).rejects.toThrow(
    'cleanup failed',
  );
  await createPage({ ...options, intent: new PageCreation('cleanup', storage) });
  expect(api.createDocument).toHaveBeenCalledTimes(1);
});
