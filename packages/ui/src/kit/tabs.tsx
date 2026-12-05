import { Tabs as TabsPrimitive } from 'radix-ui';
import type * as React from 'react';
import { cn } from './cn';
import { SelectionIndicator } from './selection-indicator';

export function Tabs({
  className,
  orientation = 'horizontal',
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      orientation={orientation}
      className={cn(
        'group/tabs flex gap-2 font-kb-ui text-[13px] text-kb-fg data-[orientation=horizontal]:flex-col',
        className,
      )}
      {...props}
    />
  );
}

export function TabsList({
  className,
  variant = 'pill',
  children,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List> & { variant?: 'pill' | 'underline' }) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      data-variant={variant}
      className={cn(
        'group/tabs-list relative isolate inline-flex w-fit items-center text-kb-fg-muted group-data-[orientation=vertical]/tabs:flex-col',
        variant === 'pill'
          ? 'rounded-kb-control border border-kb-line/60 bg-kb-sidebar p-[3px]'
          : 'border-b border-kb-line/70 bg-transparent',
        className,
      )}
      {...props}
    >
      {props.asChild ? (
        children
      ) : (
        <>
          <SelectionIndicator />
          {children}
        </>
      )}
    </TabsPrimitive.List>
  );
}

export function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        'relative inline-flex min-h-7 shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap border-0 bg-transparent px-3 py-1 text-[13px] font-medium text-kb-fg-muted outline-none',
        "transition-[color,background-color,box-shadow,border-color] duration-(--kb-dur-fast) motion-reduce:transition-none hover:text-kb-fg focus-visible:z-10 focus-visible:ring-[3px] focus-visible:ring-kb-ring pointer-coarse:min-h-8 pointer-coarse:after:absolute pointer-coarse:after:-inset-1.5 pointer-coarse:after:content-['']",
        'disabled:pointer-events-none disabled:opacity-50 data-[state=active]:font-semibold data-[state=active]:text-kb-fg',
        'group-data-[variant=pill]/tabs-list:rounded-kb-menu-item group-data-[variant=pill]/tabs-list:data-[state=active]:bg-kb-surface group-data-[variant=pill]/tabs-list:data-[state=active]:shadow-kb-card',
        'group-data-[variant=underline]/tabs-list:-mb-px group-data-[variant=underline]/tabs-list:border-b-2 group-data-[variant=underline]/tabs-list:border-transparent group-data-[variant=underline]/tabs-list:data-[state=active]:border-kb-primary group-data-[variant=underline]/tabs-list:data-[state=active]:text-kb-primary',
        'forced-colors:data-[state=active]:outline-solid forced-colors:data-[state=active]:outline-2 forced-colors:data-[state=active]:outline-current',
        '[&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
        className,
      )}
      {...props}
    />
  );
}

export function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn(
        'flex-1 outline-none data-[state=inactive]:hidden focus-visible:ring-[3px] focus-visible:ring-kb-ring',
        className,
      )}
      {...props}
    />
  );
}
