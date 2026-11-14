/** 统一处理关闭；所有离开检查通过后才销毁原生窗口。 */
export function createDesktopLifecycle(deps: {
  complete: () => Promise<void>;
  restart?: () => Promise<void>;
  reload?: () => Promise<void>;
  freeze?: () => Promise<() => void>;
  report: (message: string | null) => void;
}) {
  const guards = new Map<symbol, () => Promise<boolean>>();
  const navigationGuards = new Map<symbol, () => Promise<boolean>>();
  let pending: Promise<void> | undefined;
  const close = (action: 'close' | 'restart' | 'reload' | 'navigate' = 'close', navigate?: () => Promise<void>) => {
    if (pending !== undefined) return pending;
    const run = async () => {
      deps.report('正在确认本地保存状态…');
      let release: (() => void) | undefined;
      try {
        if (deps.freeze !== undefined) release = await deps.freeze();
        const activeGuards = action === 'navigate' ? navigationGuards : guards;
        const snapshot = [...activeGuards.entries()].reverse();
        for (const [key, guard] of snapshot) {
          if (activeGuards.has(key) && !(await guard())) {
            deps.report(null);
            return;
          }
        }
        if ([...activeGuards.keys()].some(key => !snapshot.some(([checked]) => checked === key))) {
          deps.report('界面状态已改变，请再次退出。');
          return;
        }
        if (action === 'navigate') {
          await navigate?.();
        } else if (action === 'reload') {
          if (!deps.reload) throw new Error('Reload is unavailable');
          await deps.reload();
        } else if (action === 'restart') {
          if (!deps.restart) throw new Error('Restart is unavailable');
          await deps.restart();
        } else {
          await deps.complete();
        }
        deps.report(null);
      } catch {
        deps.report(
          action === 'navigate'
            ? '无法安全跳转，请检查本地草稿或正在上传的文件后重试。'
            : action === 'reload'
              ? '无法安全重新加载，请检查本地草稿或正在上传的文件后重试。'
              : '无法安全退出，请检查本地草稿或正在上传的文件后重试。',
        );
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
    restart: () => close('restart'),
    reload: () => close('reload'),
    navigate: async (navigate: () => Promise<void>) => {
      // 已有关闭或重载可能取消；等它结束后重新检查导航，不能复用其结果而丢掉回调。
      while (pending !== undefined) await pending;
      await close('navigate', navigate);
    },
    registerNavigationGuard(guard: () => Promise<boolean>) {
      const key = Symbol('desktop document navigation');
      navigationGuards.set(key, guard);
      return () => {
        navigationGuards.delete(key);
      };
    },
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

let reloadDesktop: (() => Promise<void>) | undefined;
export function configureDesktopReload(reload: typeof reloadDesktop) {
  reloadDesktop = reload;
}
export function requestDesktopReload(): Promise<void> {
  if (!reloadDesktop) return Promise.reject(new Error('桌面保存保护尚未就绪，请稍后重试。'));
  return reloadDesktop();
}

let registerNavigationGuard: ((guard: () => Promise<boolean>) => () => void) | undefined;
export function configureDesktopNavigationGuards(register: typeof registerNavigationGuard) {
  registerNavigationGuard = register;
}
/** 文档导航沿用现有离开检查，其他路由使用 Router blocker。 */
export function registerDesktopNavigationGuard(guard: () => Promise<boolean>): () => void {
  return registerNavigationGuard?.(guard) ?? (() => {});
}
