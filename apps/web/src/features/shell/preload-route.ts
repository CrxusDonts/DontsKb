import type { AnyRouter } from '@tanstack/react-router';
import type { ShellArea } from './sidebar';

/** 悬停、聚焦或按下导航项时提前加载目标路由 chunk，缩短切页等待。 */
export function preloadShellArea(
  router: AnyRouter | undefined,
  active: ShellArea | 'search',
  area: ShellArea,
  homeActive = active === 'knowledge',
) {
  if (!router?.preloadRoute) return;
  if (area === 'knowledge' ? active === 'knowledge' && homeActive : active === area) return;
  if (area === 'agent') void router.preloadRoute({ to: '/agent' }).catch(() => undefined);
  else if (area === 'knowledge') void router.preloadRoute({ to: '/' }).catch(() => undefined);
  else if (area === 'captures') void router.preloadRoute({ to: '/captures' }).catch(() => undefined);
  else if (area === 'blog') void router.preloadRoute({ to: '/publishing' }).catch(() => undefined);
  else if (area === 'settings') void router.preloadRoute({ to: '/settings' }).catch(() => undefined);
}
