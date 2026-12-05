import { cn } from '@dontskb/ui/kit/cn';
import type { ReactNode } from 'react';

export function TopBar({
  title,
  status,
  actions,
  leading,
  scrolled = false,
  seamlessAtTop = false,
}: {
  title: ReactNode;
  status?: ReactNode;
  actions?: ReactNode;
  leading?: ReactNode;
  scrolled?: boolean | undefined;
  seamlessAtTop?: boolean | undefined;
}) {
  const blendAtTop = seamlessAtTop && !scrolled;
  return (
    <header
      data-shell-top-bar
      data-scrolled={scrolled ? 'true' : 'false'}
      data-seamless-top={seamlessAtTop ? 'true' : undefined}
      className={cn(
        'group/topbar workspace-topbar flex h-[46px] min-w-0 shrink-0 items-center gap-1.5 border-b px-2.5 py-0 text-kb-fg transition-[background-color,border-color,backdrop-filter] duration-200 ease-(--kb-ease-out) motion-reduce:transition-none sm:gap-2.5 sm:px-5',
        blendAtTop
          ? 'border-transparent bg-transparent'
          : seamlessAtTop
            ? 'border-kb-line/55 bg-kb-paper/92 backdrop-blur-sm'
            : 'border-kb-line/55 bg-kb-paper',
      )}
    >
      {leading}
      <div
        data-topbar-title
        className={cn(
          'min-w-0 truncate transition-opacity duration-200 ease-(--kb-ease-out) motion-reduce:transition-none',
          blendAtTop ? 'pointer-events-none opacity-0' : 'opacity-100',
        )}
      >
        {title}
      </div>
      {status && <div className="shrink-0 text-[12px] text-kb-fg-faint">{status}</div>}
      <div
        data-topbar-actions
        className={cn(
          'ml-auto flex shrink-0 items-center gap-1 transition-opacity duration-200 ease-(--kb-ease-out) motion-reduce:transition-none',
          blendAtTop && 'opacity-75 group-hover/topbar:opacity-100 focus-within:opacity-100',
        )}
      >
        {actions}
      </div>
    </header>
  );
}
