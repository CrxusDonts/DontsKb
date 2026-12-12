import { X } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import type * as React from 'react';
import { IconButton } from './button';
import { cn } from './cn';
import { type DialogOrigin, dialogOriginStyle, matchSharedExit } from './dialog-origin';

export { type DialogOrigin, measureDialogOrigin } from './dialog-origin';

export function Dialog(props: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />;
}

export function DialogTrigger({ className, asChild, ...props }: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return (
    <DialogPrimitive.Trigger
      data-slot="dialog-trigger"
      asChild={asChild}
      className={cn(!asChild && 'pointer-coarse:min-h-11', className)}
      {...props}
    />
  );
}

export function DialogClose({ className, asChild, ...props }: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return (
    <DialogPrimitive.Close
      data-slot="dialog-close"
      asChild={asChild}
      className={cn(!asChild && 'pointer-coarse:min-h-11', className)}
      {...props}
    />
  );
}

export function DialogOverlay({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn('kb-modal-scrim fixed inset-0 z-50 bg-(--kb-scrim) backdrop-blur-(--kb-blur-scrim)', className)}
      {...props}
    />
  );
}

const sizes = { sm: 'max-w-[400px]', md: 'max-w-[560px]', lg: 'max-w-[760px]', xl: 'max-w-[1100px]' } as const;

export function DialogContent({
  className,
  children,
  size = 'md',
  showCloseButton = true,
  sharedOrigin,
  style,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  size?: keyof typeof sizes;
  showCloseButton?: boolean;
  sharedOrigin?: DialogOrigin | undefined;
}) {
  return (
    <DialogPrimitive.Portal>
      <DialogOverlay
        data-shared-surface={sharedOrigin ? true : undefined}
        onAnimationStartCapture={sharedOrigin ? matchSharedExit : undefined}
      />
      {/* Dialog 容器本身不施加 backdrop-filter（由 DialogOverlay 承载模糊），避免破坏嵌套浮层视口坐标定位。 */}
      <DialogPrimitive.Content
        data-slot="dialog-content"
        data-shared-surface={sharedOrigin ? true : undefined}
        onAnimationStartCapture={sharedOrigin ? matchSharedExit : undefined}
        style={sharedOrigin ? { ...style, ...dialogOriginStyle(sharedOrigin) } : style}
        className={cn(
          'kb-reading-sheet [--kb-elevation:var(--kb-shadow-overlay)] fixed left-1/2 top-1/2 z-50 grid w-[calc(100%-2rem)] max-h-[calc(100dvh-2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto rounded-kb-hero-panel p-6 font-kb-ui text-[13px] text-kb-ink outline-none',
          sizes[size],
          className,
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogClose asChild>
            <IconButton
              label="关闭"
              variant="glass"
              size="md"
              icon={<X aria-hidden="true" />}
              className="absolute right-3.5 top-3.5"
            />
          </DialogClose>
        )}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export function DialogHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="dialog-header" className={cn('flex flex-col gap-2 pr-10 text-left', className)} {...props} />;
}

export function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn('m-0 pr-10 text-[17px] font-semibold tracking-[-0.01em] text-kb-ink', className)}
      {...props}
    />
  );
}

export function DialogDescription({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn('m-0 text-[13px] text-kb-ink-2', className)}
      {...props}
    />
  );
}

export function DialogFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn('flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', className)}
      {...props}
    />
  );
}
