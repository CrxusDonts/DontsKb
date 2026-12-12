import { Command as CommandPrimitive } from 'cmdk';
import { Search } from 'lucide-react';
import type * as React from 'react';
import { useRef } from 'react';
import { Button } from './button';
import { cn } from './cn';
import { Dialog, DialogContent, DialogTitle } from './dialog';
import { Kbd } from './kbd';

export function Command({ className, ...props }: React.ComponentProps<typeof CommandPrimitive>) {
  return (
    <CommandPrimitive
      data-slot="command"
      className={cn(
        'flex h-full w-full flex-col overflow-hidden rounded-kb-hero-panel bg-transparent font-kb-ui text-[13px] text-kb-ink',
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
        className="top-[12vh] flex max-h-[calc(88dvh-1rem)] max-w-[680px] translate-y-0 flex-col gap-0 overflow-hidden p-0 [&>[data-slot=dialog-close]]:right-2.5 [&>[data-slot=dialog-close]]:top-2 max-sm:inset-x-0 max-sm:left-0 max-sm:top-0 max-sm:h-dvh max-sm:max-h-dvh max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:rounded-none max-sm:border-0 max-sm:pt-[env(safe-area-inset-top)] max-sm:[&>[data-slot=dialog-close]]:top-[calc(8px+env(safe-area-inset-top))]"
      >
        <DialogTitle className="sr-only p-0">{title}</DialogTitle>
        <Command label={title} className="min-h-0 rounded-none bg-transparent" {...commandProps}>
          <div
            className="contents"
            onKeyDown={event => {
              // cmdk listens at the root. A focused filter or action owns its own Enter and arrow keys.
              const target = event.target;
              if (
                target instanceof Element &&
                !target.closest('[data-slot="command-input"], [data-slot="command-item"]')
              ) {
                event.stopPropagation();
              }
            }}
          >
            {children}
          </div>
        </Command>
        {footer != null ? (
          <div
            data-slot="command-footer"
            className="hidden h-9 shrink-0 items-center gap-3 border-t border-kb-hairline/80 bg-kb-well/55 px-4 text-[12px] text-kb-ink-2 sm:flex pointer-coarse:hidden"
          >
            {footer}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export function CommandInput({
  className,
  onClear,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Input> & { onClear?: (() => void) | undefined }) {
  return (
    <div
      data-slot="command-input-wrapper"
      className="flex h-12 shrink-0 items-center gap-2.5 border-b border-kb-hairline/80 px-4 pr-12 pointer-coarse:h-14 pointer-coarse:pr-16"
    >
      <Search aria-hidden="true" className="size-4 shrink-0 text-kb-ink-2" />
      <CommandPrimitive.Input
        data-slot="command-input"
        className={cn(
          'h-full w-full min-w-0 border-0 bg-transparent p-0 text-[14px] max-md:text-base text-kb-ink caret-kb-amber outline-none placeholder:text-kb-ink-3 disabled:cursor-not-allowed disabled:opacity-50',
          className,
        )}
        {...props}
      />
      {onClear && (
        <Button
          aria-label="清空搜索词"
          type="button"
          variant="ghost"
          className="min-w-11 px-2 text-kb-ink-2 pointer-coarse:min-h-11"
          onClick={onClear}
        >
          清空
        </Button>
      )}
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
      className={cn('py-6 text-center text-[13px] text-kb-ink-2', className)}
      {...props}
    />
  );
}

export function CommandGroup({ className, ...props }: React.ComponentProps<typeof CommandPrimitive.Group>) {
  return (
    <CommandPrimitive.Group
      data-slot="command-group"
      className={cn(
        'overflow-hidden p-1.5 text-kb-ink [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[12px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-kb-ink-2',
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
        'relative flex min-h-9 cursor-default select-none items-center gap-2 rounded-kb-ribbon px-3 py-1.5 text-[13px] outline-none pointer-coarse:min-h-11',
        'data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50 data-[selected=true]:bg-kb-well data-[selected=true]:font-medium data-[selected=true]:text-kb-ink data-[selected=true]:[&_svg]:text-kb-amber',
        'forced-colors:data-[selected=true]:outline-solid forced-colors:data-[selected=true]:outline-2 forced-colors:data-[selected=true]:outline-current',
        '[&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-kb-ink-2',
        className,
      )}
      {...props}
    >
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        {hint ? <span className="text-[11.5px] font-normal text-kb-ink-2">{hint}</span> : null}
        <span className="flex items-center gap-2">{children}</span>
      </span>
      {shortcut ? <Kbd className="ml-auto hidden shrink-0 sm:inline-flex">{shortcut}</Kbd> : null}
    </CommandPrimitive.Item>
  );
}

export function CommandSeparator({ className, ...props }: React.ComponentProps<typeof CommandPrimitive.Separator>) {
  return (
    <CommandPrimitive.Separator
      data-slot="command-separator"
      className={cn('h-[0.5px] bg-kb-hairline', className)}
      {...props}
    />
  );
}
