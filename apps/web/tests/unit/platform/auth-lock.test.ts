import { expect, it } from 'vitest';
import { createPlatformAuthLock } from '../../../src/platform/auth-lock';

it('keeps browser authentication closed when Web Locks are unavailable', () => {
  expect(createPlatformAuthLock('web', undefined)).toBeUndefined();
});

it('serializes desktop callers while allowing a nested independent storage lock', async () => {
  const lock = createPlatformAuthLock('desktop', undefined)!;
  const order: string[] = [];
  let release = () => {};
  const gate = new Promise<void>(resolve => {
    release = resolve;
  });
  const first = lock(async () => {
    order.push('refresh 1');
    await lock(async () => {
      order.push('nested storage');
    }, 'storage');
    await gate;
    order.push('refresh 1 done');
  });
  const second = lock(async () => {
    order.push('refresh 2');
  });
  await lock(async () => {
    order.push('logout storage');
  }, 'storage');
  expect(order).toEqual(['refresh 1', 'logout storage', 'nested storage']);
  release();
  await Promise.all([first, second]);
  expect(order).toEqual(['refresh 1', 'logout storage', 'nested storage', 'refresh 1 done', 'refresh 2']);
});

it('releases a desktop queue after a rejected operation', async () => {
  const lock = createPlatformAuthLock('desktop', undefined)!;
  await expect(
    lock(async () => {
      throw new Error('failed');
    }),
  ).rejects.toThrow('failed');
  expect(await lock(async () => 'next')).toBe('next');
});
