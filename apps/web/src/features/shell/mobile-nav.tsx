import { cn } from '@dontskb/ui/kit/cn';
import { useRouter } from '@tanstack/react-router';
import { Search } from 'lucide-react';
import { navigateFromLink, useCachedAgentHasAttention, useCachedCaptureTotal } from './area-nav';
import { preloadShellArea } from './preload-route';
import type { ShellArea } from './sidebar';
import { mobileWorkspaceAreas } from './workspace-areas';

export function MobileNav({
  active,
  captureCount,
  agentHasAttention,
  onNavigate,
  onSearch,
}: {
  active: ShellArea | 'search';
  captureCount?: number | undefined;
  agentHasAttention?: boolean | undefined;
  onNavigate: (href: string) => void;
  onSearch: () => void;
}) {
  const items = mobileWorkspaceAreas();
  const router = useRouter({ warn: false });
  const cachedCaptureTotal = useCachedCaptureTotal();
  const cachedAgentAttention = useCachedAgentHasAttention();
  const visibleCaptureCount = captureCount ?? cachedCaptureTotal;
  const visibleAgentAttention = agentHasAttention ?? cachedAgentAttention;
  const preload = (area: ShellArea) => preloadShellArea(router, active, area);
  const itemClass = (area: string) =>
    cn(
      'flex h-14 min-w-11 flex-1 flex-col items-center justify-center gap-0.5 border-0 bg-transparent text-[10.5px] leading-tight no-underline outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-kb-ring',
      active === area ? 'font-semibold text-kb-primary' : 'text-kb-fg-muted hover:text-kb-fg',
    );
  const iconPillClass = (area: string) =>
    cn(
      'relative inline-flex h-7 w-12 items-center justify-center rounded-full transition-colors duration-(--kb-dur-fast)',
      active === area && 'bg-kb-tint text-kb-primary',
    );
  return (
    <nav aria-label="主导航" className="flex h-14 w-full items-center">
      {items.map(({ area, href, label, icon: Icon }) => {
        const showCaptureDot =
          area === 'captures' && typeof visibleCaptureCount === 'number' && visibleCaptureCount > 0;
        const showAgentDot = area === 'agent' && visibleAgentAttention;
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
            <span className={iconPillClass(area)}>
              <Icon size={19} aria-hidden="true" />
              {showCaptureDot ? (
                <span
                  aria-hidden="true"
                  data-capture-dot=""
                  className="absolute top-0.5 right-2.5 size-[7px] rounded-full bg-kb-accent ring-[1.5px] ring-kb-surface"
                />
              ) : null}
              {showAgentDot ? (
                <span
                  aria-hidden="true"
                  data-agent-attention-dot=""
                  className="absolute top-0.5 right-2.5 size-[7px] rounded-full bg-kb-accent ring-[1.5px] ring-kb-surface"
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
        <span className={iconPillClass('search')}>
          <Search size={19} aria-hidden="true" />
        </span>
        搜索
      </button>
    </nav>
  );
}
