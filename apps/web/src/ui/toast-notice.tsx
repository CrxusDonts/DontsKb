import { XIcon } from '@phosphor-icons/react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from './button';
import './toast-notice.css';

function toastViewport(): HTMLElement {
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
    <div className="toast-notice" data-tone={tone} role={tone === 'error' ? 'alert' : 'status'}>
      <div className="toast-notice-content">{children}</div>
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
