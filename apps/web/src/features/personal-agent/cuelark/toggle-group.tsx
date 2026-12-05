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
      segmented: 'gap-0 rounded-full border-0 bg-kb-well p-[2px]',
      outline: 'kb-glass-chrome gap-0 rounded-full p-[2px]',
      ghost: 'gap-1',
    },
    size: { sm: 'h-ctl-sm', md: 'h-ctl-md', lg: 'h-ctl-lg' },
  },
  defaultVariants: { variant: 'segmented', size: 'md' },
});

const itemVariants = cva(
  "relative z-10 inline-flex h-full cursor-pointer items-center justify-center gap-1.5 text-[13px] font-medium whitespace-nowrap text-kb-ink-2 outline-none transition-colors duration-(--kb-dur-tab) ease-(--kb-ease-out) hover:text-kb-ink focus-visible:z-20 focus-visible:ring-[3px] focus-visible:ring-kb-ring disabled:pointer-events-none disabled:opacity-50 pointer-coarse:min-h-11 data-[state=on]:font-semibold data-[state=on]:text-kb-ink [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        segmented:
          'rounded-full data-[state=on]:bg-kb-segment-thumb data-[state=on]:shadow-kb-segment forced-colors:data-[state=on]:outline-solid forced-colors:data-[state=on]:outline-2 forced-colors:data-[state=on]:outline-current',
        outline: 'rounded-full data-[state=on]:bg-kb-well data-[state=on]:text-kb-ink',
        ghost: 'rounded-full hover:bg-kb-hover data-[state=on]:bg-kb-well data-[state=on]:text-kb-ink',
      },
      size: {
        sm: 'px-3 text-[12px]',
        md: 'px-3.5',
        lg: 'px-4 text-[13.5px]',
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
