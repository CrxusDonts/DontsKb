import { XIcon } from '@phosphor-icons/react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from './button';
import './toast-notice.css';

export function toastViewport(): HTMLElement {
  const existing = document.getElementById('dontskb-toast-viewport');
  if (existing) return existing;
  const viewport = document.createElement('div');
  viewport.id = 'dontskb-toast-viewport';
  viewport.className = 'toast-notice-viewport';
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
      className="toast-notice flex shrink-0 max-w-full items-center gap-3 rounded-xl border border-solid border-subtle bg-raised px-4 py-3 text-xs leading-relaxed text-foreground shadow-[var(--shadow-float)] pointer-events-auto data-[tone=error]:border-[var(--status-danger-border)] data-[tone=error]:bg-[var(--status-danger-surface)] data-[tone=error]:text-danger"
      data-tone={tone}
      role={tone === 'error' ? 'alert' : 'status'}
    >
      <div className="toast-notice-content min-w-0 [overflow-wrap:anywhere]">{children}</div>
      {action}
      {onDismiss === undefined ? null : (
        <Button type="button" variant="ghost" size="icon" aria-label="关闭通知" onClick={onDismiss}>
          <XIcon size={16} aria-hidden="true" />
        </Button>
      )}
    </div>,
    toastViewport(),
  );
}
