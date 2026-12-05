'use client';

import {
  Sheet as KitSheet,
  SheetClose as KitSheetClose,
  SheetContent as KitSheetContent,
  SheetDescription as KitSheetDescription,
  SheetTitle as KitSheetTitle,
  SheetTrigger as KitSheetTrigger,
} from '@dontskb/ui/kit/sheet';
import type * as React from 'react';

import { enterChildren, enterOnce, motionScale, useMergedRef } from './motion';
import { cn } from './utils';

const Sheet = KitSheet;
const SheetTrigger = KitSheetTrigger;
const SheetClose = KitSheetClose;
const SheetTitle = KitSheetTitle;
const SheetDescription = KitSheetDescription;

type SheetSide = React.ComponentProps<typeof KitSheetContent>['side'];

const FROM: Record<SheetSide, { xPercent?: number; yPercent?: number }> = {
  right: { xPercent: 100 },
  left: { xPercent: -100 },
  bottom: { yPercent: 100 },
};

/** Slides in on the house ease; its sections then settle in one after another. */
function enter(node: HTMLElement | null) {
  if (!node || node.dataset.entered !== undefined) return;
  const scale = motionScale(node);
  const side = (node.dataset.side as SheetSide | undefined) ?? 'right';
  enterOnce(node, () => ({ ...FROM[side] }), { duration: 0.35 });
  node.dataset.entered = '';
  if (scale) enterChildren(node.children, { opacity: 0, y: 10 * scale }, { stagger: 0.05, delay: 0.08 });
}

function SheetContent({
  className,
  children,
  side = 'right',
  showClose = true,
  ref,
  ...props
}: Omit<React.ComponentProps<typeof KitSheetContent>, 'side' | 'showCloseButton'> & {
  side?: SheetSide;
  showClose?: boolean;
}) {
  const mergedRef = useMergedRef(enter, ref);
  return (
    <KitSheetContent
      ref={mergedRef}
      side={side}
      showCloseButton={showClose}
      className={cn('cuelark-agent', className)}
      {...props}
    >
      {children}
    </KitSheetContent>
  );
}

export { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle, SheetTrigger };
