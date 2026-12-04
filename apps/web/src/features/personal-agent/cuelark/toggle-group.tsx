'use client';

import { SelectionIndicator } from '@dontskb/ui/kit/selection-indicator';
import { cva, type VariantProps } from 'class-variance-authority';
import { ToggleGroup as ToggleGroupPrimitive } from 'radix-ui';
import * as React from 'react';

import { cn } from './utils';

const groupVariants = cva('relative isolate inline-flex w-fit items-center', {
  variants: {
    variant: {
      /** One raised chip glides to the pressed item via `@dontskb/ui/kit/selection-indicator`. */
      segmented: 'gap-0 rounded-kb-control border border-kb-line/60 bg-kb-sidebar p-[3px]',
      outline: 'gap-0 rounded-kb-control border border-kb-line/85 bg-kb-surface shadow-kb-card',
      ghost: 'gap-1',
    },
    size: { sm: 'h-ctl-sm', md: 'h-ctl-md', lg: 'h-ctl-lg' },
  },
  defaultVariants: { variant: 'segmented', size: 'md' },
});

const itemVariants = cva(
  "relative z-10 inline-flex h-full cursor-pointer items-center justify-center gap-1.5 text-[13px] font-medium whitespace-nowrap text-kb-fg-muted outline-none transition-colors duration-(--kb-dur-fast) hover:text-kb-fg focus-visible:z-20 focus-visible:ring-[3px] focus-visible:ring-kb-ring disabled:pointer-events-none disabled:opacity-50 pointer-coarse:min-h-11 data-[state=on]:font-semibold data-[state=on]:text-kb-fg [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        segmented:
          'rounded-kb-menu-item data-[state=on]:bg-kb-surface data-[state=on]:shadow-kb-card forced-colors:data-[state=on]:outline-solid forced-colors:data-[state=on]:outline-2 forced-colors:data-[state=on]:outline-current',
        outline:
          'border-s border-kb-line first:border-s-0 data-[state=on]:bg-kb-tint data-[state=on]:text-kb-tint-fg first:rounded-s-[calc(var(--kb-radius-control)-1px)] last:rounded-e-[calc(var(--kb-radius-control)-1px)]',
        ghost: 'rounded-kb-menu-item hover:bg-kb-hover data-[state=on]:bg-kb-tint data-[state=on]:text-kb-tint-fg',
      },
      size: {
        sm: 'px-2.5 text-[12px]',
        md: 'px-3',
        lg: 'px-3.5 text-[13.5px]',
      },
    },
    defaultVariants: { variant: 'segmented', size: 'md' },
  },
);

type GroupContext = VariantProps<typeof itemVariants>;
const ToggleGroupContext = React.createContext<GroupContext>({ variant: 'segmented', size: 'md' });

function ToggleGroup({
  className,
  variant = 'segmented',
  size = 'md',
  children,
  ...props
}: React.ComponentProps<typeof ToggleGroupPrimitive.Root> & VariantProps<typeof groupVariants>) {
  // A segmented control always has a selection: pressing the active item again keeps it selected.
  const single = props.type === 'single' ? (props as Extract<typeof props, { type: 'single' }>) : null;
  const [kept, setKept] = React.useState(single?.defaultValue ?? '');
  if (single && variant === 'segmented') {
    const { onValueChange, value } = single;
    Object.assign(props, {
      value: value ?? kept,
      defaultValue: undefined,
      onValueChange: (next: string) => {
        if (!next) return;
        setKept(next);
        onValueChange?.(next);
      },
    });
  }

  return (
    <ToggleGroupPrimitive.Root
      data-slot={variant === 'segmented' ? 'segmented' : 'toggle-group'}
      data-variant={variant}
      className={cn(groupVariants({ variant, size }), className)}
      {...props}
    >
      {variant === 'segmented' && <SelectionIndicator />}
      <ToggleGroupContext.Provider value={{ variant, size }}>{children}</ToggleGroupContext.Provider>
    </ToggleGroupPrimitive.Root>
  );
}

function ToggleGroupItem({ className, ...props }: React.ComponentProps<typeof ToggleGroupPrimitive.Item>) {
  const { variant, size } = React.useContext(ToggleGroupContext);
  return (
    <ToggleGroupPrimitive.Item
      data-slot="toggle-group-item"
      className={cn(itemVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export { ToggleGroup, ToggleGroupItem };
