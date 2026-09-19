import type { AuthLock } from '../features/auth/auth-session';
import { refreshStorageKey } from '../features/auth/auth-storage';
import type { RuntimePlatform } from './runtime';

export function createPlatformAuthLock(
  kind: RuntimePlatform['kind'],
  locks: Pick<LockManager, 'request'> | undefined,
): AuthLock | undefined {
  if (locks !== undefined)
    return async (run, scope) =>
      await locks.request(scope === 'storage' ? `${refreshStorageKey}:storage` : refreshStorageKey, run);
  if (kind === 'web') return undefined;

  // Native desktop guarantees one process and one main window. Its local queues
  // are safe without Web Locks; browsers must still coordinate across tabs.
  const queues = new Map<string, Promise<void>>();
  return async (run, scope = 'refresh') => {
    const previous = queues.get(scope) ?? Promise.resolve();
    let release = () => {};
    queues.set(
      scope,
      new Promise<void>(resolve => {
        release = resolve;
      }),
    );
    await previous;
    try {
      return await run();
    } finally {
      release();
    }
  };
}
