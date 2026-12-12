'use client';

import {
  Popover as KitPopover,
  PopoverContent as KitPopoverContent,
  PopoverTrigger as KitPopoverTrigger,
} from '@dontskb/ui/kit/popover';
import { Popover as PopoverPrimitive } from 'radix-ui';
import type * as React from 'react';

import { cn } from './utils';

const Popover = KitPopover;
const PopoverTrigger = KitPopoverTrigger;

function PopoverAnchor(props: React.ComponentProps<typeof PopoverPrimitive.Anchor>) {
  return <PopoverPrimitive.Anchor data-slot="popover-anchor" {...props} />;
}

function PopoverContent({
  className,
  align = 'center',
  sideOffset = 6,
  ...props
}: React.ComponentProps<typeof KitPopoverContent>) {
  return (
    <KitPopoverContent
      align={align}
      sideOffset={sideOffset}
      className={cn('cuelark-agent p-4', className)}
      {...props}
    />
  );
}

export { Popover, PopoverAnchor, PopoverContent, PopoverTrigger };
