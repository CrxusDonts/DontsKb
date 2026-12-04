'use client';

import { DialogOverlay } from '@dontskb/ui/kit/dialog';
import {
  Sheet as KitSheet,
  SheetClose as KitSheetClose,
  SheetContent as KitSheetContent,
  SheetDescription as KitSheetDescription,
  SheetTitle as KitSheetTitle,
  SheetTrigger as KitSheetTrigger,
} from '@dontskb/ui/kit/sheet';
import { cva, type VariantProps } from 'class-variance-authority';
import { Dialog as SheetPrimitive } from 'radix-ui';
import type * as React from 'react';

import { enterChildren, enterOnce, motionScale, useMergedRef } from './motion';
import { cn } from './utils';

const Sheet = KitSheet;
const SheetTrigger = KitSheetTrigger;
const SheetClose = KitSheetClose;
const SheetTitle = KitSheetTitle;
const SheetDescription = KitSheetDescription;

const sheetSideVariants = cva(
  'fixed z-50 flex flex-col gap-4 overflow-y-auto border-kb-line/60 bg-kb-surface font-kb-ui text-[13px] text-kb-fg shadow-kb-overlay outline-none dark:border-kb-line-strong/70 data-[state=closed]:animate-out data-[state=closed]:duration-200 data-[state=closed]:ease-in',
  {
    variants: {
      side: {
        right:
          'inset-y-0 right-0 h-full w-[min(92vw,380px)] border-l data-[state=closed]:slide-out-to-right',
        left: 'inset-y-0 left-0 h-full w-[min(86vw,320px)] border-r data-[state=closed]:slide-out-to-left',
        top: 'inset-x-0 top-0 h-auto border-b data-[state=closed]:slide-out-to-top',
        bottom:
          'inset-x-0 bottom-0 max-h-[85dvh] rounded-t-kb-dialog border-t data-[state=closed]:slide-out-to-bottom',
      },
    },
    defaultVariants: { side: 'right' },
  },
);

const FROM: Record<string, { xPercent?: number; yPercent?: number }> = {
  right: { xPercent: 100 },
  left: { xPercent: -100 },
  top: { yPercent: -100 },
  bottom: { yPercent: 100 },
};

/** Slides in on the house ease; its sections then settle in one after another. */
function enter(node: HTMLElement | null) {
  if (!node || node.dataset.entered !== undefined) return;
  const scale = motionScale(node);
  enterOnce(node, () => ({ ...FROM[node.dataset.side ?? 'right'] }), { duration: 0.35 });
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
}: React.ComponentProps<typeof SheetPrimitive.Content> &
  VariantProps<typeof sheetSideVariants> & { showClose?: boolean }) {
  const mergedRef = useMergedRef(enter, ref);
  const resolvedSide = side ?? 'right';

  if (showClose && resolvedSide !== 'top') {
    return (
      <KitSheetContent
        ref={mergedRef}
        side={resolvedSide}
        className={cn('cuelark-agent', className)}
        {...props}
      >
        {children}
      </KitSheetContent>
    );
  }

  return (
    <SheetPrimitive.Portal>
      <DialogOverlay data-slot="sheet-overlay" className="cuelark-agent" />
      <SheetPrimitive.Content
        ref={mergedRef}
        data-slot="sheet-content"
        data-side={resolvedSide}
        className={cn('cuelark-agent', sheetSideVariants({ side: resolvedSide }), className)}
        {...props}
      >
        {children}
      </SheetPrimitive.Content>
    </SheetPrimitive.Portal>
  );
}

function SheetHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div data-slot="sheet-header" className={cn('cue-dash-b flex flex-col gap-1.5 p-5 pe-20', className)} {...props} />
  );
}

function SheetBody({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="sheet-body" className={cn('flex-1 overflow-y-auto px-5', className)} {...props} />;
}

function SheetFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="sheet-footer"
      className={cn(
        'cue-dash-t mt-auto flex flex-col-reverse gap-2 bg-muted/40 p-5 sm:flex-row sm:justify-end',
        className,
      )}
      {...props}
    />
  );
}

export {
  Sheet,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetBody,
  SheetFooter,
  SheetTitle,
  SheetDescription,
};
