/** Shared close transaction; native window destruction happens only after all guards accept. */
export function createDesktopLifecycle(deps: {
  complete: () => Promise<void>;
  restart?: () => Promise<void>;
  freeze?: () => Promise<() => void>;
  report: (message: string | null) => void;
}) {
  const guards = new Map<symbol, () => Promise<boolean>>();
  let pending: Promise<void> | undefined;
  const close = (restart = false) => {
    if (pending !== undefined) return pending;
    const run = async () => {
      deps.report('正在确认本地保存状态…');
      let release: (() => void) | undefined;
      try {
        if (deps.freeze !== undefined) release = await deps.freeze();
        const snapshot = [...guards.entries()].reverse();
        for (const [key, guard] of snapshot) {
          if (guards.has(key) && !(await guard())) {
            deps.report(null);
            return;
          }
        }
        if ([...guards.keys()].some(key => !snapshot.some(([checked]) => checked === key))) {
          deps.report('界面状态已改变，请再次退出。');
          return;
        }
        if (restart) {
          if (!deps.restart) throw new Error('Restart is unavailable');
          await deps.restart();
        } else {
          await deps.complete();
        }
        deps.report(null);
      } catch {
        deps.report('无法安全退出，请检查本地草稿或正在上传的文件后重试。');
      } finally {
        release?.();
      }
    };
    pending = run().finally(() => {
      pending = undefined;
    });
    return pending;
  };
  return {
    close: () => close(),
    restart: () => close(true),
    register(guard: () => Promise<boolean>) {
      const key = Symbol('desktop departure');
      guards.set(key, guard);
      return () => {
        guards.delete(key);
      };
    },
  };
}

let registerDeparture: ((guard: () => Promise<boolean>) => () => void) | undefined;
export function configureDesktopDeparture(register: typeof registerDeparture) {
  registerDeparture = register;
}
export function registerDesktopDeparture(guard: () => Promise<boolean>): () => void {
  return registerDeparture?.(guard) ?? (() => {});
}
