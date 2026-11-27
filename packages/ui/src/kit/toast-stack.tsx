import { X } from 'lucide-react';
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
          className="pointer-events-auto flex max-w-full shrink-0 items-center gap-3 rounded-kb-surface border border-kb-line-strong/20 bg-kb-float-bg px-3.5 py-2 text-[13px] text-kb-float-fg shadow-kb-overlay dark:border-kb-line-strong/60 data-[tone=error]:border-kb-danger/35 data-[tone=error]:bg-kb-danger-tint data-[tone=error]:text-kb-danger"
          data-tone={item.tone}
          role={item.tone === 'error' ? 'alert' : 'status'}
        >
          <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">{item.content}</div>
          {item.action}
          <IconButton
            label="关闭通知"
            icon={<X aria-hidden="true" />}
            className="text-inherit hover:bg-kb-float-fg/12 hover:text-inherit"
            onClick={() => onDismiss(item.id)}
          />
        </li>
      ))}
    </ul>
  );
}
