'use client';

import {
  DropdownMenu as KitDropdownMenu,
  DropdownMenuContent as KitDropdownMenuContent,
  DropdownMenuItem as KitDropdownMenuItem,
  DropdownMenuLabel as KitDropdownMenuLabel,
  DropdownMenuSeparator as KitDropdownMenuSeparator,
  DropdownMenuTrigger as KitDropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { CheckIcon, ChevronRightIcon, CircleIcon } from 'lucide-react';
import { DropdownMenu as DropdownMenuPrimitive } from 'radix-ui';
import type * as React from 'react';

import { popIn, useMergedRef } from './motion';
import { cn } from './utils';

const surface =
  'cuelark-agent kb-glass z-50 min-w-[9rem] origin-(--radix-dropdown-menu-content-transform-origin) overflow-x-hidden overflow-y-auto rounded-kb-surface border border-kb-line/60 p-1 font-kb-ui text-kb-fg shadow-kb-overlay dark:border-kb-line-strong/70 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95';

const item =
  "relative flex cursor-default items-center gap-2 rounded-kb-menu-item px-2.5 py-1.5 text-[13px] outline-none select-none transition-colors duration-(--kb-dur-fast) focus:bg-kb-tint focus:text-kb-tint-fg data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[inset]:ps-8 pointer-coarse:min-h-11 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-kb-fg-muted";

const DropdownMenu = KitDropdownMenu;
const DropdownMenuTrigger = KitDropdownMenuTrigger;

function DropdownMenuPortal(props: React.ComponentProps<typeof DropdownMenuPrimitive.Portal>) {
  return <DropdownMenuPrimitive.Portal data-slot="dropdown-menu-portal" {...props} />;
}

function DropdownMenuContent({
  className,
  sideOffset = 6,
  ref,
  ...props
}: React.ComponentProps<typeof KitDropdownMenuContent>) {
  const mergedRef = useMergedRef(popIn, ref);
  return (
    <KitDropdownMenuContent
      ref={mergedRef}
      sideOffset={sideOffset}
      className={cn('cuelark-agent', className)}
      {...props}
    />
  );
}

function DropdownMenuGroup(props: React.ComponentProps<typeof DropdownMenuPrimitive.Group>) {
  return <DropdownMenuPrimitive.Group data-slot="dropdown-menu-group" {...props} />;
}

function DropdownMenuItem({
  className,
  inset,
  variant = 'default',
  ...props
}: Omit<React.ComponentProps<typeof KitDropdownMenuItem>, 'tone'> & {
  inset?: boolean;
  variant?: 'default' | 'destructive';
}) {
  return (
    <KitDropdownMenuItem
      tone={variant === 'destructive' ? 'danger' : 'default'}
      data-inset={inset}
      data-variant={variant}
      className={cn(inset && 'ps-8', className)}
      {...props}
    />
  );
}

function DropdownMenuCheckboxItem({
  className,
  children,
  checked,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.CheckboxItem>) {
  return (
    <DropdownMenuPrimitive.CheckboxItem
      data-slot="dropdown-menu-checkbox-item"
      className={cn(item, 'ps-8', className)}
      checked={checked}
      {...props}
    >
      <span className="pointer-events-none absolute start-2 flex size-3.5 items-center justify-center">
        <DropdownMenuPrimitive.ItemIndicator>
          <CheckIcon className="size-4 !text-primary" />
        </DropdownMenuPrimitive.ItemIndicator>
      </span>
      {children}
    </DropdownMenuPrimitive.CheckboxItem>
  );
}

function DropdownMenuRadioGroup(props: React.ComponentProps<typeof DropdownMenuPrimitive.RadioGroup>) {
  return <DropdownMenuPrimitive.RadioGroup data-slot="dropdown-menu-radio-group" {...props} />;
}

function DropdownMenuRadioItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.RadioItem>) {
  return (
    <DropdownMenuPrimitive.RadioItem
      data-slot="dropdown-menu-radio-item"
      className={cn(item, 'ps-8', className)}
      {...props}
    >
      <span className="pointer-events-none absolute start-2 flex size-3.5 items-center justify-center">
        <DropdownMenuPrimitive.ItemIndicator>
          <CircleIcon className="size-2 fill-primary !text-primary" />
        </DropdownMenuPrimitive.ItemIndicator>
      </span>
      {children}
    </DropdownMenuPrimitive.RadioItem>
  );
}

function DropdownMenuLabel({
  className,
  inset,
  ...props
}: React.ComponentProps<typeof KitDropdownMenuLabel> & { inset?: boolean }) {
  return (
    <KitDropdownMenuLabel
      data-inset={inset}
      className={cn('cue-label px-2 pt-2 pb-1 data-[inset]:ps-8', className)}
      {...props}
    />
  );
}

function DropdownMenuSeparator({ className, ...props }: React.ComponentProps<typeof KitDropdownMenuSeparator>) {
  return <KitDropdownMenuSeparator className={cn('-mx-1 my-1', className)} {...props} />;
}

/** A right-aligned keyboard hint, styled as a keycap. */
function DropdownMenuShortcut({ className, ...props }: React.ComponentProps<'kbd'>) {
  return <kbd data-slot="dropdown-menu-shortcut" className={cn('cue-kbd ms-auto', className)} {...props} />;
}

function DropdownMenuSub(props: React.ComponentProps<typeof DropdownMenuPrimitive.Sub>) {
  return <DropdownMenuPrimitive.Sub data-slot="dropdown-menu-sub" {...props} />;
}

function DropdownMenuSubTrigger({
  className,
  inset,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.SubTrigger> & { inset?: boolean }) {
  return (
    <DropdownMenuPrimitive.SubTrigger
      data-slot="dropdown-menu-sub-trigger"
      data-inset={inset}
      className={cn(item, 'data-[state=open]:bg-kb-tint data-[state=open]:text-kb-tint-fg', className)}
      {...props}
    >
      {children}
      <ChevronRightIcon className="ms-auto size-4" />
    </DropdownMenuPrimitive.SubTrigger>
  );
}

function DropdownMenuSubContent({
  className,
  ref,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.SubContent>) {
  const mergedRef = useMergedRef(popIn, ref);
  return (
    <DropdownMenuPrimitive.SubContent
      ref={mergedRef}
      data-slot="dropdown-menu-sub-content"
      className={cn(surface, className)}
      {...props}
    />
  );
}

export {
  DropdownMenu,
  DropdownMenuPortal,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
};
