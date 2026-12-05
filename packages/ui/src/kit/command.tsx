import { Command as CommandPrimitive } from 'cmdk';
import { Search } from 'lucide-react';
import type * as React from 'react';
import { useRef } from 'react';
import { cn } from './cn';
import { Dialog, DialogContent, DialogTitle } from './dialog';
import { Kbd } from './kbd';

export function Command({ className, ...props }: React.ComponentProps<typeof CommandPrimitive>) {
  return (
    <CommandPrimitive
      data-slot="command"
      className={cn(
        'flex h-full w-full flex-col overflow-hidden rounded-kb-control bg-kb-surface font-kb-ui text-[13px] text-kb-fg',
        className,
      )}
      {...props}
    />
  );
}

export function CommandDialog({
  open,
  onOpenChange,
  title,
  children,
  footer,
  commandProps,
  onEscapeKeyDown,
  onCloseAutoFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  commandProps?: React.ComponentProps<typeof Command>;
  onEscapeKeyDown?: React.ComponentProps<typeof DialogContent>['onEscapeKeyDown'];
  onCloseAutoFocus?: React.ComponentProps<typeof DialogContent>['onCloseAutoFocus'];
}) {
  const returnFocus = useRef<HTMLElement | null>(null);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        onEscapeKeyDown={onEscapeKeyDown}
        onOpenAutoFocus={() => {
          returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        }}
        onCloseAutoFocus={event => {
          onCloseAutoFocus?.(event);
          if (event.defaultPrevented) return;
          // 受控命令面板没有 DialogTrigger，需自行恢复打开前的焦点。
          if (returnFocus.current?.isConnected) {
            event.preventDefault();
            returnFocus.current.focus();
          }
        }}
        className="top-[12vh] flex max-h-[calc(88dvh-1rem)] max-w-[680px] translate-y-0 flex-col gap-0 overflow-hidden border-kb-line/60 bg-kb-surface p-0 dark:border-kb-line-strong/70 [&>[data-slot=dialog-close]]:right-2 [&>[data-slot=dialog-close]]:top-[7px] max-sm:inset-x-0 max-sm:left-0 max-sm:top-0 max-sm:h-dvh max-sm:max-h-dvh max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:rounded-none max-sm:border-0 max-sm:pt-[env(safe-area-inset-top)] max-sm:[&>[data-slot=dialog-close]]:top-[calc(7px+env(safe-area-inset-top))]"
      >
        <DialogTitle className="sr-only p-0">{title}</DialogTitle>
        <Command label={title} className="min-h-0 rounded-none bg-transparent" {...commandProps}>
          {children}
        </Command>
        {footer != null ? (
          <div
            data-slot="command-footer"
            className="hidden h-9 shrink-0 items-center gap-3 border-t border-kb-line bg-kb-sidebar px-4 text-[12px] text-kb-fg-muted sm:flex pointer-coarse:hidden"
          >
            {footer}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export function CommandInput({ className, ...props }: React.ComponentProps<typeof CommandPrimitive.Input>) {
  return (
    <div
      data-slot="command-input-wrapper"
      className="flex h-[46px] shrink-0 items-center gap-2 border-b border-kb-line px-4 pr-12"
    >
      <Search aria-hidden="true" className="size-4 shrink-0 text-kb-fg-muted" />
      <CommandPrimitive.Input
        data-slot="command-input"
        className={cn(
          'h-full w-full min-w-0 border-0 bg-transparent p-0 text-[13px] max-md:text-base text-kb-fg outline-none placeholder:text-kb-fg-muted disabled:cursor-not-allowed disabled:opacity-50',
          className,
        )}
        {...props}
      />
    </div>
  );
}

export function CommandList({
  className,
  label = '搜索结果',
  ...props
}: React.ComponentProps<typeof CommandPrimitive.List>) {
  return (
    <CommandPrimitive.List
      data-slot="command-list"
      label={label}
      className={cn(
        'max-h-[360px] min-h-0 flex-1 scroll-py-1 overflow-x-hidden overflow-y-auto max-sm:max-h-none',
        className,
      )}
      {...props}
    />
  );
}

export function CommandEmpty({ className, ...props }: React.ComponentProps<typeof CommandPrimitive.Empty>) {
  return (
    <CommandPrimitive.Empty
      data-slot="command-empty"
      className={cn('py-6 text-center text-[13px] text-kb-fg-muted', className)}
      {...props}
    />
  );
}

export function CommandGroup({ className, ...props }: React.ComponentProps<typeof CommandPrimitive.Group>) {
  return (
    <CommandPrimitive.Group
      data-slot="command-group"
      className={cn(
        'overflow-hidden p-1.5 text-kb-fg [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11.5px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-kb-fg-muted',
        className,
      )}
      {...props}
    />
  );
}

export function CommandItem({
  className,
  children,
  shortcut,
  hint,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Item> & { shortcut?: string; hint?: string }) {
  return (
    <CommandPrimitive.Item
      data-slot="command-item"
      className={cn(
        'relative flex min-h-8 cursor-default select-none items-center gap-2 rounded-kb-menu-item px-3 py-1.5 text-[13px] outline-none pointer-coarse:min-h-11',
        'data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50 data-[selected=true]:bg-kb-tint data-[selected=true]:text-kb-tint-fg',
        'before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full before:bg-kb-primary before:opacity-0 data-[selected=true]:before:opacity-100',
        'forced-colors:data-[selected=true]:outline-solid forced-colors:data-[selected=true]:outline-2 forced-colors:data-[selected=true]:outline-current',
        '[&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
        className,
      )}
      {...props}
    >
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        {hint ? <span className="text-[11.5px] text-kb-fg-faint">{hint}</span> : null}
        <span className="flex items-center gap-2">{children}</span>
      </span>
      {shortcut ? <Kbd className="ml-auto hidden shrink-0 sm:inline-flex">{shortcut}</Kbd> : null}
    </CommandPrimitive.Item>
  );
}

export function CommandSeparator({ className, ...props }: React.ComponentProps<typeof CommandPrimitive.Separator>) {
  return (
    <CommandPrimitive.Separator data-slot="command-separator" className={cn('h-px bg-kb-line', className)} {...props} />
  );
}
