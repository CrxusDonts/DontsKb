import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { IconButton } from './button';

/** Controlled receipts: callers own expiry and retry; every persistent error remains visible. */
export function ToastStack({
  items,
  onDismiss,
}: {
  items: readonly { id: string; tone: 'success' | 'error'; content: ReactNode; action?: ReactNode | undefined }[];
  onDismiss: (id: string) => void;
}) {
  return (
    <ul aria-label="通知" className="m-0 flex w-full list-none flex-col items-center gap-2 p-0">
      {items.map(item => (
        <li
          key={item.id}
          className="kb-glass-chrome kb-tabular [--kb-elevation:var(--kb-shadow-overlay)] pointer-events-auto flex max-w-full shrink-0 items-center gap-2.5 rounded-full px-4 py-2 text-[13px] text-kb-ink data-[tone=error]:border-kb-danger/40 data-[tone=error]:text-kb-danger motion-safe:animate-[kb-overlay-in_var(--kb-dur-overlay)_var(--kb-ease-out)]"
          data-tone={item.tone}
          role={item.tone === 'error' ? 'alert' : 'status'}
        >
          {item.tone === 'error' ? (
            <AlertCircle aria-hidden="true" className="size-4 shrink-0 text-kb-danger" />
          ) : (
            <CheckCircle2 aria-hidden="true" className="size-4 shrink-0 text-kb-success" />
          )}
          <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">{item.content}</div>
          {item.action}
          <IconButton
            label="关闭通知"
            size="sm"
            icon={<X aria-hidden="true" />}
            className="text-inherit hover:bg-kb-hover hover:text-inherit"
            onClick={() => onDismiss(item.id)}
          />
        </li>
      ))}
    </ul>
  );
}
