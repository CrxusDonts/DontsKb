import type { ReactNode } from 'react';

export function TopBar({
  title,
  status,
  actions,
  leading,
}: {
  title: ReactNode;
  status?: ReactNode;
  actions?: ReactNode;
  leading?: ReactNode;
}) {
  return (
    <header
      data-shell-top-bar
      className="workspace-topbar flex h-[46px] min-w-0 shrink-0 items-center gap-2.5 border-b border-kb-line px-4 py-0 text-kb-fg"
    >
      {leading}
      <div className="min-w-0 truncate">{title}</div>
      {status && <div className="shrink-0 text-[12px] text-kb-fg-faint">{status}</div>}
      <div className="ml-auto flex shrink-0 items-center gap-1">{actions}</div>
    </header>
  );
}
