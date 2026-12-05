import { cn } from '@dontskb/ui/kit/cn';
import { QueryClientContext } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { type MouseEvent, useContext, useSyncExternalStore } from 'react';
import type { CaptureStats } from '../captures/capture-api';
import { preloadShellArea } from './preload-route';
import type { ShellArea } from './sidebar';
import { workspaceAreas } from './workspace-areas';

const CAPTURE_STATS_QUERY_KEY = ['captures', 'stats'] as const;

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
  'relative flex h-9 min-w-0 items-center gap-2.5 rounded-full px-3 text-[13.5px] text-kb-ink-2 no-underline transition-colors duration-(--kb-dur-fast) hover:bg-kb-hover hover:text-kb-ink focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-kb-ring pointer-coarse:min-h-11 aria-[current=page]:bg-kb-well aria-[current=page]:font-semibold aria-[current=page]:text-kb-ink';

export function useCachedCaptureTotal(): number | undefined {
  const queryClient = useContext(QueryClientContext);
  return useSyncExternalStore(
    onStoreChange => {
      if (!queryClient) return () => {};
      return queryClient.getQueryCache().subscribe(event => {
        const key = event.query.queryKey;
        if (key[0] === CAPTURE_STATS_QUERY_KEY[0] && key[1] === CAPTURE_STATS_QUERY_KEY[1]) {
          onStoreChange();
        }
      });
    },
    () => queryClient?.getQueryData<CaptureStats>(CAPTURE_STATS_QUERY_KEY)?.total,
    () => undefined,
  );
}

export function useCachedAgentHasAttention(): boolean {
  const queryClient = useContext(QueryClientContext);
  return useSyncExternalStore(
    onStoreChange => {
      if (!queryClient) return () => {};
      return queryClient.getQueryCache().subscribe(event => {
        const key = event.query.queryKey;
        if (key[0] === 'personal-agent' && key[1] === 'conversations') {
          onStoreChange();
        }
      });
    },
    () => {
      if (!queryClient) return false;
      const queries = queryClient.getQueryCache().findAll({ queryKey: ['personal-agent', 'conversations'] });
      return queries.some(query => {
        const data = query.state.data;
        return (
          Array.isArray(data) &&
          data.some(
            item =>
              typeof item === 'object' &&
              item !== null &&
              'attention' in item &&
              Array.isArray((item as { attention?: unknown }).attention) &&
              (item as { attention: unknown[] }).attention.length > 0,
          )
        );
      });
    },
    () => false,
  );
}

export function AreaNav({
  active,
  homeActive = active === 'knowledge',
  captureCount,
  onNavigate,
}: {
  active: ShellArea;
  homeActive?: boolean | undefined;
  captureCount?: number | undefined;
  onNavigate: (href: string) => void;
}) {
  const areas = workspaceAreas();
  const router = useRouter({ warn: false });
  const cachedCaptureTotal = useCachedCaptureTotal();
  const visibleCaptureCount = captureCount ?? cachedCaptureTotal;
  const preload = (area: ShellArea) => preloadShellArea(router, active, area, homeActive);
  return (
    <nav aria-label="主导航" className="grid shrink-0 gap-0.5">
      {areas.map(({ area, href, label, icon: Icon }) => {
        const isCurrent = area === 'knowledge' ? active === 'knowledge' && homeActive : active === area;
        const showCaptureCount =
          area === 'captures' && typeof visibleCaptureCount === 'number' && visibleCaptureCount > 0;
        return (
          <a
            key={area}
            href={href}
            aria-label={label}
            aria-current={isCurrent ? 'page' : undefined}
            className={cn(sidebarLinkClass)}
            onMouseEnter={() => preload(area)}
            onPointerDown={() => preload(area)}
            onFocus={() => preload(area)}
            onClick={event => navigateFromLink(event, href, onNavigate)}
          >
            <Icon
              size={16}
              className={cn('shrink-0', isCurrent ? 'text-kb-amber' : 'text-kb-ink-2')}
              aria-hidden="true"
            />
            <span className="truncate">{label}</span>
            {showCaptureCount ? (
              <span
                aria-hidden="true"
                className={cn(
                  'kb-tabular ml-auto shrink-0 text-[12px] font-medium',
                  isCurrent ? 'text-kb-ink' : 'text-kb-ink-2',
                )}
              >
                {visibleCaptureCount > 99 ? '99+' : visibleCaptureCount}
              </span>
            ) : null}
          </a>
        );
      })}
    </nav>
  );
}
