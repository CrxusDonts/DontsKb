import { cn } from '@dontskb/ui/kit/cn';
import { useRouter } from '@tanstack/react-router';
import type { MouseEvent } from 'react';
import type { ShellArea } from './sidebar';
import { workspaceAreas } from './workspace-areas';

export function navigateFromLink(
  event: MouseEvent<HTMLAnchorElement>,
  href: string,
  onNavigate: (href: string) => void,
) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  onNavigate(href);
}

export const sidebarLinkClass =
  'flex h-8 min-w-0 items-center gap-2 rounded-[9px] px-2.5 text-[13px] text-kb-fg no-underline hover:bg-white/45 focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-kb-ring pointer-coarse:min-h-11 aria-[current=page]:bg-white/85 aria-[current=page]:font-semibold aria-[current=page]:shadow-[0_1px_2px_rgb(30_60_40/0.06)] [[data-theme=dark]_&]:hover:bg-white/5 [[data-theme=dark]_&]:aria-[current=page]:bg-white/10';

export function AreaNav({
  active,
  onNavigate,
  inboxCount,
}: {
  active: ShellArea;
  onNavigate: (href: string) => void;
  inboxCount?: number | undefined;
}) {
  const areas = workspaceAreas();
  const router = useRouter({ warn: false });
  const preload = (area: ShellArea) => {
    if (!router?.preloadRoute || active === area) return;
    if (area === 'agent') void router.preloadRoute({ to: '/agent' }).catch(() => undefined);
    else if (area === 'knowledge') void router.preloadRoute({ to: '/' }).catch(() => undefined);
    else if (area === 'captures') void router.preloadRoute({ to: '/captures' }).catch(() => undefined);
    else if (area === 'blog') void router.preloadRoute({ to: '/publishing' }).catch(() => undefined);
    else if (area === 'settings') void router.preloadRoute({ to: '/settings' }).catch(() => undefined);
  };
  return (
    <nav aria-label="主导航" className="grid shrink-0 gap-0.5">
      {areas.map(({ area, href, label, icon: Icon }) => (
        <a
          key={area}
          href={href}
          aria-current={active === area ? 'page' : undefined}
          className={cn(sidebarLinkClass)}
          onMouseEnter={() => preload(area)}
          onFocus={() => preload(area)}
          onClick={event => navigateFromLink(event, href, onNavigate)}
        >
          <Icon size={16} className="shrink-0" aria-hidden="true" />
          {label}
          {area === 'captures' && inboxCount !== undefined && inboxCount > 0 && (
            <span className="ml-auto text-[11.5px] font-normal tabular-nums text-kb-fg-muted">
              {inboxCount > 999 ? '999+' : inboxCount}
            </span>
          )}
        </a>
      ))}
    </nav>
  );
}
