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
  const floatingTitlePill = seamlessAtTop && scrolled;
  return (
    <header
      data-shell-top-bar
      data-scrolled={scrolled ? 'true' : 'false'}
      data-seamless-top={seamlessAtTop ? 'true' : undefined}
      className="group/topbar workspace-topbar flex h-[54px] min-w-0 shrink-0 items-center gap-2 border-0 bg-transparent px-3 py-0 text-kb-ink sm:gap-2.5 sm:px-5"
    >
      {leading}
      <div
        data-topbar-title
        className={cn(
          'min-w-0 truncate transition-[opacity,transform,background-color,box-shadow] duration-200 ease-(--kb-ease-out) motion-reduce:transition-none',
          blendAtTop
            ? 'pointer-events-none opacity-0'
            : floatingTitlePill
              ? 'kb-glass-chrome inline-flex max-w-full items-center rounded-full px-3.5 py-1.5 text-[13px] font-medium text-kb-ink opacity-100'
              : 'text-[14px] font-semibold text-kb-ink opacity-100',
        )}
      >
        {title}
      </div>
      {status && <div className="shrink-0 text-[12px] text-kb-ink-2">{status}</div>}
      <div
        data-topbar-actions
        className={cn(
          'ml-auto flex shrink-0 items-center gap-1.5 transition-opacity duration-200 ease-(--kb-ease-out) motion-reduce:transition-none',
          blendAtTop && 'opacity-85 group-hover/topbar:opacity-100 focus-within:opacity-100',
        )}
      >
        {actions}
      </div>
    </header>
  );
}
