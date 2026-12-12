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

import { cn } from './utils';

const Sheet = KitSheet;
const SheetTrigger = KitSheetTrigger;
const SheetClose = KitSheetClose;
const SheetTitle = KitSheetTitle;
const SheetDescription = KitSheetDescription;

type SheetSide = React.ComponentProps<typeof KitSheetContent>['side'];

function SheetContent({
  className,
  children,
  side = 'right',
  showClose = true,
  ...props
}: Omit<React.ComponentProps<typeof KitSheetContent>, 'side' | 'showCloseButton'> & {
  side?: SheetSide;
  showClose?: boolean;
}) {
  return (
    <KitSheetContent side={side} showCloseButton={showClose} className={cn('cuelark-agent', className)} {...props}>
      {children}
    </KitSheetContent>
  );
}

export { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle, SheetTrigger };
