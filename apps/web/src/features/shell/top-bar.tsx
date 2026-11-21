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
        'workspace-topbar flex h-[46px] min-w-0 shrink-0 items-center gap-2.5 border-b px-4 py-0 text-kb-fg transition-[background-color,border-color,backdrop-filter] duration-200 ease-(--kb-ease-out) motion-reduce:transition-none',
        blendAtTop
          ? 'border-transparent bg-transparent'
          : seamlessAtTop
            ? 'border-kb-line bg-kb-surface/85 backdrop-blur-md'
            : 'border-kb-line',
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
      <div className="ml-auto flex shrink-0 items-center gap-1">{actions}</div>
    </header>
  );
}
