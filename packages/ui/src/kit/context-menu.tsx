import { ContextMenu as MenuPrimitive } from 'radix-ui';
import type * as React from 'react';
import { cn } from './cn';

export function ContextMenu(props: React.ComponentProps<typeof MenuPrimitive.Root>) {
  return <MenuPrimitive.Root data-slot="context-menu" {...props} />;
}

export function ContextMenuTrigger({ className, ...props }: React.ComponentProps<typeof MenuPrimitive.Trigger>) {
  return (
    <MenuPrimitive.Trigger
      data-slot="context-menu-trigger"
      className={cn('pointer-coarse:min-h-11', className)}
      {...props}
    />
  );
}

export function ContextMenuContent({
  className,
  onEscapeKeyDown,
  onFocusCapture,
  onKeyDownCapture,
  ...props
}: React.ComponentProps<typeof MenuPrimitive.Content>) {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Content
        data-slot="context-menu-content"
        onKeyDownCapture={event => {
          if (event.nativeEvent.isComposing) {
            event.stopPropagation();
            return;
          }
          onKeyDownCapture?.(event);
        }}
        onFocusCapture={event => {
          onFocusCapture?.(event);
          if (!event.defaultPrevented && event.target === event.currentTarget)
            event.currentTarget.querySelector<HTMLElement>('[role="menuitem"]:not([data-disabled])')?.focus();
        }}
        onEscapeKeyDown={event => {
          if (event.isComposing) event.preventDefault();
          onEscapeKeyDown?.(event);
        }}
        className={cn(
          'z-50 min-w-[190px] max-h-(--radix-context-menu-content-available-height) overflow-y-auto rounded-kb-surface border border-kb-line/60 bg-kb-surface p-1 font-kb-ui text-kb-fg shadow-kb-overlay outline-none dark:border-kb-line-strong/70',
          'data-[state=open]:animate-[kb-overlay-in_var(--kb-dur-overlay)_var(--kb-ease-out)]',
          className,
        )}
        {...props}
      />
    </MenuPrimitive.Portal>
  );
}

export function ContextMenuItem({
  className,
  children,
  shortcut,
  tone = 'default',
  ...props
}: React.ComponentProps<typeof MenuPrimitive.Item> & { shortcut?: string; tone?: 'default' | 'danger' }) {
  return (
    <MenuPrimitive.Item
      data-slot="context-menu-item"
      data-tone={tone}
      className={cn(
        'relative flex cursor-default select-none items-center gap-2 rounded-kb-menu-item px-2.5 py-1.5 text-[13px] outline-none transition-colors duration-(--kb-dur-fast) data-[disabled]:pointer-events-none data-[disabled]:opacity-50 pointer-coarse:min-h-11 [&_svg]:size-4 [&_svg]:shrink-0',
        tone === 'danger'
          ? 'text-kb-danger data-[highlighted]:bg-kb-danger-tint data-[highlighted]:text-kb-danger'
          : 'data-[highlighted]:bg-kb-tint data-[highlighted]:text-kb-tint-fg',
        className,
      )}
      {...props}
    >
      {children}
      {shortcut && (
        <span data-slot="context-menu-shortcut" className="ml-auto font-kb-mono text-[11px] text-kb-fg-muted">
          {shortcut}
        </span>
      )}
    </MenuPrimitive.Item>
  );
}

export function ContextMenuSeparator({ className, ...props }: React.ComponentProps<typeof MenuPrimitive.Separator>) {
  return (
    <MenuPrimitive.Separator
      data-slot="context-menu-separator"
      className={cn('my-1 h-px bg-kb-line', className)}
      {...props}
    />
  );
}

export function ContextMenuLabel({ className, ...props }: React.ComponentProps<typeof MenuPrimitive.Label>) {
  return (
    <MenuPrimitive.Label
      data-slot="context-menu-label"
      className={cn('px-2.5 py-1.5 text-[12px] font-medium text-kb-fg-muted', className)}
      {...props}
    />
  );
}
