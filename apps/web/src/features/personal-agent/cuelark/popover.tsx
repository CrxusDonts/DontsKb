'use client';

import {
  Popover as KitPopover,
  PopoverContent as KitPopoverContent,
  PopoverTrigger as KitPopoverTrigger,
} from '@dontskb/ui/kit/popover';
import { Popover as PopoverPrimitive } from 'radix-ui';
import type * as React from 'react';

import { popIn, useMergedRef } from './motion';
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
  ref,
  ...props
}: React.ComponentProps<typeof KitPopoverContent>) {
  const mergedRef = useMergedRef(popIn, ref);
  return (
    <KitPopoverContent
      ref={mergedRef}
      align={align}
      sideOffset={sideOffset}
      className={cn('cuelark-agent p-4', className)}
      {...props}
    />
  );
}

export { Popover, PopoverAnchor, PopoverContent, PopoverTrigger };
