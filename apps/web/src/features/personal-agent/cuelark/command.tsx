'use client';

import {
  Command as KitCommand,
  CommandEmpty as KitCommandEmpty,
  CommandGroup as KitCommandGroup,
  CommandInput as KitCommandInput,
  CommandItem as KitCommandItem,
  CommandList as KitCommandList,
  CommandSeparator as KitCommandSeparator,
} from '@dontskb/ui/kit/command';
import { useCommandState } from 'cmdk';
import * as React from 'react';

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './dialog';
import { cn } from './utils';

/** Combines a local ref with the one passed in props (React 19 passes `ref` as a regular prop). */
function useMergedRef<T>(...refs: (React.Ref<T> | undefined)[]): React.RefCallback<T> {
  return React.useCallback((node: T | null) => {
    for (const ref of refs) {
      if (typeof ref === 'function') ref(node);
      else if (ref) (ref as React.RefObject<T | null>).current = node;
    }
  }, refs);
}

const Command = KitCommand;
const CommandInput = KitCommandInput;
const CommandEmpty = KitCommandEmpty;

/** A command palette in a dialog; open it from a ⌘K handler. */
function CommandDialog({
  title = 'Command palette',
  description = 'Search for a command to run.',
  children,
  className,
  ...props
}: React.ComponentProps<typeof Dialog> & { title?: string; description?: string; className?: string }) {
  return (
    <Dialog {...props}>
      <DialogContent className={cn('top-[12vh] mt-0 gap-0 p-0', className)} showClose={false} instant>
        <DialogHeader className="sr-only">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <Command>{children}</Command>
      </DialogContent>
    </Dialog>
  );
}

function CommandList({ className, ...props }: React.ComponentProps<typeof KitCommandList>) {
  return <KitCommandList className={cn('p-1', className)} {...props} />;
}

/**
 * cmdk keeps the selected item visible with element.scrollIntoView(), which also scrolls the whole page when the
 * palette is embedded in content (it selects the first item on mount). Keep that scrolling inside the list.
 */
function scrollWithinList(node: HTMLElement | null) {
  if (!node) return;
  node.scrollIntoView = () => {
    const list = node.closest<HTMLElement>('[cmdk-list]');
    if (!list) return;
    const l = list.getBoundingClientRect();
    const r = node.getBoundingClientRect();
    if (r.top < l.top) list.scrollTop -= l.top - r.top;
    else if (r.bottom > l.bottom) list.scrollTop += r.bottom - l.bottom;
  };
}

function CommandGroup({ className, ref, ...props }: React.ComponentProps<typeof KitCommandGroup>) {
  const mergedRef = useMergedRef(
    (node: HTMLDivElement | null) => scrollWithinList(node?.querySelector<HTMLElement>('[cmdk-group-heading]') ?? null),
    ref,
  );
  return <KitCommandGroup ref={mergedRef} className={className} {...props} />;
}

/** A visual divider. Presentational (not role="separator"), so a listbox only holds options and groups, as ARIA requires. */
function CommandSeparator({
  className,
  alwaysRender,
  ...props
}: React.ComponentProps<typeof KitCommandSeparator> & { alwaysRender?: boolean }) {
  const searching = useCommandState(state => Boolean(state.search));
  if (searching && !alwaysRender) return null;
  return <KitCommandSeparator role="none" className={cn('-mx-1', className)} {...props} />;
}

function CommandItem({ className, ref, ...props }: React.ComponentProps<typeof KitCommandItem>) {
  const mergedRef = useMergedRef(scrollWithinList, ref);
  return <KitCommandItem ref={mergedRef} className={className} {...props} />;
}

function CommandShortcut({ className, ...props }: React.ComponentProps<'kbd'>) {
  return <kbd data-slot="command-shortcut" className={cn('cue-kbd ms-auto', className)} {...props} />;
}

export {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
};
