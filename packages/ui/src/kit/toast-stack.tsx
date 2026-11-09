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
          className="pointer-events-auto flex max-w-full shrink-0 items-center gap-3 rounded-full border border-kb-line bg-kb-fg px-3.5 py-2 text-[13px] text-kb-surface shadow-kb-overlay data-[tone=error]:border-kb-danger data-[tone=error]:bg-kb-danger-tint data-[tone=error]:text-kb-danger"
          data-tone={item.tone}
          role={item.tone === 'error' ? 'alert' : 'status'}
        >
          <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">{item.content}</div>
          {item.action}
          <IconButton
            label="关闭通知"
            icon={<X aria-hidden="true" />}
            className="text-inherit"
            onClick={() => onDismiss(item.id)}
          />
        </li>
      ))}
    </ul>
  );
}
