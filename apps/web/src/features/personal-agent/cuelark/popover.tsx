'use client';

import {
  Popover as KitPopover,
  PopoverContent as KitPopoverContent,
  PopoverTrigger as KitPopoverTrigger,
} from '@dontskb/ui/kit/popover';
import { Popover as PopoverPrimitive } from 'radix-ui';
import type * as React from 'react';

import { marksIn, popIn, useMergedRef } from './motion';
import { cn } from './utils';

const Popover = KitPopover;
const PopoverTrigger = KitPopoverTrigger;

function PopoverAnchor(props: React.ComponentProps<typeof PopoverPrimitive.Anchor>) {
  return <PopoverPrimitive.Anchor data-slot="popover-anchor" {...props} />;
}

function enterWithMarks(node: HTMLElement | null) {
  popIn(node);
  if (node) marksIn(node, 0.05);
}

/** `marks` frames the panel in crop marks that close in as it opens. */
function PopoverContent({
  className,
  align = 'center',
  sideOffset = 6,
  marks = false,
  ref,
  ...props
}: React.ComponentProps<typeof KitPopoverContent> & { marks?: boolean }) {
  const mergedRef = useMergedRef(marks ? enterWithMarks : popIn, ref);
  return (
    <KitPopoverContent
      ref={mergedRef}
      align={align}
      sideOffset={sideOffset}
      className={cn('cuelark-agent p-4', marks && 'cue-marks', className)}
      {...props}
    />
  );
}

export { Popover, PopoverTrigger, PopoverContent, PopoverAnchor };
