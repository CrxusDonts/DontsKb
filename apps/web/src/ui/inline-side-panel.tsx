import { cn } from '@dontskb/ui/kit/cn';
import type { ReactNode } from 'react';

/** The rail and its edge move with the canvas; the closed controls leave the DOM immediately. */
export function InlineSidePanel({
  open,
  width,
  resizing = false,
  label,
  className,
  children,
}: {
  open: boolean;
  width: number | string;
  resizing?: boolean;
  label?: string;
  className?: string;
  children: ReactNode;
}) {
  const Container = label ? 'aside' : 'div';
  return (
    <Container
      data-shell-layout-transition
      data-resizing={resizing || undefined}
      aria-label={label}
      aria-hidden={!open || undefined}
      inert={!open}
      className={cn(
        'relative min-h-0 shrink-0 overflow-hidden bg-kb-panel',
        !resizing &&
          'motion-safe:transition-[width] motion-safe:duration-(--kb-dur-panel) motion-safe:ease-(--kb-ease-out)',
        className,
      )}
      style={{ width: open ? width : 0 }}
    >
      <div className="relative box-border flex h-full min-h-0 flex-col border-l border-kb-line/65" style={{ width }}>
        {open && children}
      </div>
    </Container>
  );
}
