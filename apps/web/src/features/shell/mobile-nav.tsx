import { cn } from '@dontskb/ui/kit/cn';
import { useRouter } from '@tanstack/react-router';
import { Search } from 'lucide-react';
import { navigateFromLink } from './area-nav';
import { preloadShellArea } from './preload-route';
import type { ShellArea } from './sidebar';
import { workspaceAreas } from './workspace-areas';

export function MobileNav({
  active,
  onNavigate,
  onSearch,
}: {
  active: ShellArea | 'search';
  onNavigate: (href: string) => void;
  onSearch: () => void;
}) {
  const items = workspaceAreas();
  const router = useRouter({ warn: false });
  const preload = (area: ShellArea) => preloadShellArea(router, active, area);
  const itemClass = (area: string) =>
    cn(
      'flex min-h-11 min-w-11 flex-1 flex-col items-center justify-center gap-0.5 border-0 bg-transparent text-[10.5px] no-underline outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-kb-ring',
      active === area ? 'font-semibold text-kb-primary' : 'text-kb-fg-muted hover:text-kb-fg',
    );
  return (
    <nav aria-label="主导航" className="flex w-full items-center">
      {items.map(({ area, href, label, icon: Icon }) => (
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
          <Icon size={19} aria-hidden="true" />
          {label}
        </a>
      ))}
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
