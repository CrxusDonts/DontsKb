import { createEmptyDocument } from '@dontskb/editor';
import { describe, expect, it, vi } from 'vitest';
import { PageCreation } from '../../../../src/features/documents/creation/page-creation';

describe('page creation intent', () => {
  it('reuses frozen input after lost response and remount, then reuses receipt after follow-up failure', async () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => {
        data.set(key, value);
      },
      removeItem: (key: string) => {
        data.delete(key);
      },
    };
    const input = { title: 'first', content: createEmptyDocument('a'), parentId: null };
    const createDocument = vi
      .fn()
      .mockRejectedValueOnce(new Error('response lost'))
      .mockResolvedValue({ id: 'created' });
    const first = new PageCreation('test', storage);
    await expect(first.create({ createDocument }, input)).rejects.toThrow('response lost');
    const remount = new PageCreation('test', storage);
    expect(await remount.create({ createDocument }, { ...input, title: 'changed' })).toEqual({ id: 'created' });
    expect(createDocument.mock.calls[1]![0]).toEqual(createDocument.mock.calls[0]![0]);
    const again = new PageCreation('test', storage);
    await again.create({ createDocument }, input);
    expect(createDocument).toHaveBeenCalledTimes(2);
    expect(again.confirmed).toBe(true);
  });
});

it('does not replay another account intent and refuses a receipt after account changes', async () => {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
  const input = { title: 'first', content: createEmptyDocument('a') };
  let accountId = 'a';
  let current = true;
  const api = {
    creationScope: async () => ({ accountId, isCurrent: () => current }),
    createDocument: vi.fn().mockRejectedValueOnce(new Error('lost')).mockResolvedValue({ id: 'created' }),
  };
  const intent = new PageCreation('account', storage);
  await expect(intent.create(api, input)).rejects.toThrow('lost');
  accountId = 'b';
  await intent.create(api, input);
  expect(api.createDocument.mock.calls[0]![0].operationId).not.toEqual(
    api.createDocument.mock.calls[1]![0].operationId,
  );
  accountId = 'a';
  api.createDocument.mockImplementationOnce(async () => {
    current = false;
    return { id: 'created' };
  });
  await expect(intent.create(api, input)).rejects.toThrow('账号会话已改变');
  expect(intent.confirmed).toBe(false);
});

it('reports malformed persisted intent only when attempting recovery', async () => {
  const intent = new PageCreation('bad', { getItem: () => '{invalid', setItem: () => {}, removeItem: () => {} });
  await expect(
    intent.create({ createDocument: vi.fn() }, { title: 'a', content: createEmptyDocument('a') }),
  ).rejects.toThrow();
});
