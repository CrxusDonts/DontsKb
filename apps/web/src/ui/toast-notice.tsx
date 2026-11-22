import { IconButton } from '@dontskb/ui/kit/button';
import { X as XIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

export function toastViewport(): HTMLElement {
  const existing = document.getElementById('dontskb-toast-viewport');
  if (existing) return existing;
  const viewport = document.createElement('div');
  viewport.id = 'dontskb-toast-viewport';
  viewport.className =
    'fixed inset-x-4 max-md:top-[calc(3.5rem+env(safe-area-inset-top))] md:bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-[90] mx-auto flex max-h-[calc(100dvh-2rem)] flex-col items-center gap-2 overflow-y-auto pointer-events-none font-kb-ui';
  document.body.append(viewport);
  return viewport;
}

/** Presentation only: callers own expiry, retry and operation identity. Never moves focus. */
export function ToastNotice({
  children,
  action,
  onDismiss,
  tone = 'info',
}: {
  children: ReactNode;
  action?: ReactNode;
  onDismiss?: () => void;
  tone?: 'info' | 'error';
}) {
  return createPortal(
    <div
      className="pointer-events-auto flex max-w-full shrink-0 items-center gap-3 rounded-kb-surface border border-kb-line-strong/30 bg-kb-float-bg px-3.5 py-2 text-[13px] leading-relaxed text-kb-float-fg shadow-kb-overlay dark:border-kb-line-strong data-[tone=error]:border-kb-danger/40 data-[tone=error]:bg-kb-danger-tint data-[tone=error]:text-kb-danger"
      data-tone={tone}
      role={tone === 'error' ? 'alert' : 'status'}
    >
      <div className="min-w-0 [overflow-wrap:anywhere] [&_.text-kb-fg-muted]:text-inherit [&_.text-kb-fg-muted]:opacity-80">
        {children}
      </div>
      {action && (
        <span className="shrink-0 [&_button]:border-transparent [&_button]:bg-transparent [&_button]:text-inherit [&_button]:underline [&_button]:hover:bg-kb-float-fg/12">
          {action}
        </span>
      )}
      {onDismiss === undefined ? null : (
        <IconButton
          label="关闭通知"
          className="text-inherit hover:bg-kb-float-fg/12 hover:text-inherit"
          icon={<XIcon size={16} aria-hidden="true" />}
          onClick={onDismiss}
        />
      )}
    </div>,
    toastViewport(),
  );
}
