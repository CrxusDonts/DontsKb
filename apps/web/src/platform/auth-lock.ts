type AuthLock = <T>(run: () => Promise<T>, scope?: 'session' | 'storage') => Promise<T>;
import type { RuntimePlatform } from './runtime';

export function createPlatformAuthLock(
  kind: RuntimePlatform['kind'],
  locks: Pick<LockManager, 'request'> | undefined,
): AuthLock | undefined {
  if (locks !== undefined)
    return async (run, scope) =>
      await locks.request(
        scope === 'storage' ? `dontskb:backend:session:v1:storage` : 'dontskb:backend:session:v1',
        run,
      );
  if (kind === 'web') return undefined;

  // 原生桌面只有一个进程和主窗口，本地队列无需 Web Locks；浏览器仍须协调多个标签页。
  const queues = new Map<string, Promise<void>>();
  return async (run, scope = 'session') => {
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
