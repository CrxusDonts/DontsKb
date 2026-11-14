import type { PlatformAppAction } from '../platform/app-actions';

interface NativeActionRouter {
  navigate: (options: { href: string } | { to: '/captures' }) => Promise<unknown>;
  history: { canGoBack: () => boolean; back: () => void };
  state: { location: { pathname: string } };
}

export function createNativeActionHandler(router: NativeActionRouter) {
  return (action: PlatformAppAction) => {
    if (action.type === 'navigate') {
      // 取消路由 blocker 后 promise 可能不结束，不能一直占用原生离开保护。
      void router.navigate({ href: action.href }).catch(() => action.onError?.());
    } else if (action.type === 'back') {
      if (router.history.canGoBack()) router.history.back();
      else action.fallback?.();
    } else {
      void router
        .navigate({ to: '/captures' })
        .then(() => {
          if (router.state.location.pathname !== '/captures') return;
          requestAnimationFrame(() =>
            requestAnimationFrame(() => window.dispatchEvent(new Event('dontskb:capture-compose'))),
          );
        })
        .catch(() => action.onError?.());
    }
  };
}
