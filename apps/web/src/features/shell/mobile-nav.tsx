import { cn } from '@dontskb/ui/kit/cn';
import { useRouter } from '@tanstack/react-router';
import { Search } from 'lucide-react';
import { navigateFromLink, useCachedCaptureTotal } from './area-nav';
import { preloadShellArea } from './preload-route';
import type { ShellArea } from './sidebar';
import { mobileWorkspaceAreas } from './workspace-areas';

export function MobileNav({
  active,
  captureCount,
  onNavigate,
  onSearch,
}: {
  active: ShellArea | 'search';
  captureCount?: number | undefined;
  onNavigate: (href: string) => void;
  onSearch: () => void;
}) {
  const items = mobileWorkspaceAreas();
  const router = useRouter({ warn: false });
  const cachedCaptureTotal = useCachedCaptureTotal();
  const visibleCaptureCount = captureCount ?? cachedCaptureTotal;
  const preload = (area: ShellArea) => preloadShellArea(router, active, area);
  const itemClass = (area: string) =>
    cn(
      'flex min-h-11 min-w-11 flex-1 flex-col items-center justify-center gap-0.5 border-0 bg-transparent text-[10.5px] no-underline outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-kb-ring',
      active === area ? 'font-semibold text-kb-primary' : 'text-kb-fg-muted hover:text-kb-fg',
    );
  return (
    <nav aria-label="主导航" className="flex w-full items-center">
      {items.map(({ area, href, label, icon: Icon }) => {
        const showCaptureDot =
          area === 'captures' && typeof visibleCaptureCount === 'number' && visibleCaptureCount > 0;
        return (
          <a
            key={area}
            href={href}
            aria-label={label}
            aria-current={active === area ? 'page' : undefined}
            className={itemClass(area)}
            onPointerDown={() => preload(area)}
            onFocus={() => preload(area)}
            onClick={event => navigateFromLink(event, href, onNavigate)}
          >
            <span className="relative inline-flex">
              <Icon size={19} aria-hidden="true" />
              {showCaptureDot ? (
                <span
                  aria-hidden="true"
                  data-capture-dot=""
                  className="absolute -top-0.5 -right-1.5 size-[7px] rounded-full bg-kb-accent ring-[1.5px] ring-kb-sidebar"
                />
              ) : null}
            </span>
            {label}
          </a>
        );
      })}
      <button
        type="button"
        aria-current={active === 'search' ? 'page' : undefined}
        className={itemClass('search')}
        onClick={onSearch}
      >
        <Search size={19} aria-hidden="true" />
        搜索
      </button>
    </nav>
  );
}
