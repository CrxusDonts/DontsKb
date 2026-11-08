import { Dialog } from '@dontskb/ui/dialog';
import type { ReactNode } from 'react';
export function AgentSettingsSurface({
  title,
  presentation = 'dialog',
  close,
  className,
  children,
}: {
  title: string;
  presentation?: 'dialog' | 'page';
  close: () => void;
  className?: string;
  children: ReactNode;
}) {
  if (presentation === 'page')
    return (
      <section aria-label={title} className="settings-card agent-settings-panel">
        {children}
      </section>
    );
  return (
    <Dialog
      open
      aria-label={title}
      onOpenChange={open => {
        if (!open) close();
      }}
      className={className}
    >
      {children}
    </Dialog>
  );
}
