import { XIcon } from '@phosphor-icons/react';
import type { ReactNode } from 'react';
import { AnimatedToastStack } from './beui/toast-stack';
import { Button } from './button';

export function ToastStack({
  items,
  onDismiss,
}: {
  items: readonly { id: string; tone: 'success' | 'error'; content: ReactNode; action?: ReactNode | undefined }[];
  onDismiss: (id: string) => void;
}) {
  return (
    <AnimatedToastStack
      toasts={items.map(item => ({ id: item.id, title: item.content, status: item.tone }))}
      maxVisible={Infinity}
      placement="static"
      portal={false}
      className="w-full max-w-none"
      classNames={{ surface: 'border-subtle bg-raised text-foreground shadow-[var(--shadow-float)]' }}
      renderToast={toast => {
        const item = items.find(value => value.id === toast.id)!;
        return (
          <div
            className="flex min-w-0 items-center gap-3 text-xs leading-relaxed"
            role={item.tone === 'error' ? 'alert' : 'status'}
          >
            <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">{item.content}</div>
            {item.action}
            <Button type="button" variant="ghost" size="icon" aria-label="关闭通知" onClick={() => onDismiss(item.id)}>
              <XIcon size={16} aria-hidden />
            </Button>
          </div>
        );
      }}
    />
  );
}
