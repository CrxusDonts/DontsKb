'use client';

import {
  Dialog as KitDialog,
  DialogClose as KitDialogClose,
  DialogContent as KitDialogContent,
  DialogDescription as KitDialogDescription,
  DialogFooter as KitDialogFooter,
  DialogHeader as KitDialogHeader,
  DialogOverlay as KitDialogOverlay,
  DialogTitle as KitDialogTitle,
  DialogTrigger as KitDialogTrigger,
} from '@dontskb/ui/kit/dialog';
import { Dialog as DialogPrimitive } from 'radix-ui';
import type * as React from 'react';

import { enterOnce, marksIn, motionScale, useMergedRef } from './motion';
import { cn } from './utils';

/** Rise into place, then the crop marks close in on the panel like a registration lock. */
function enter(node: HTMLElement | null) {
  if (!node) return;
  if (node.dataset.entered !== undefined) return;
  node.dataset.entered = '';
  enterOnce(node, s => ({ opacity: 0, y: 10 * s, scale: 1 - 0.03 * s }), { duration: 0.28 });
  if (motionScale(node)) marksIn(node, 0.06);
}

const Dialog = KitDialog;
const DialogTrigger = KitDialogTrigger;
const DialogClose = KitDialogClose;
const DialogHeader = KitDialogHeader;
const DialogTitle = KitDialogTitle;
const DialogDescription = KitDialogDescription;

function DialogPortal(props: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogOverlay({ className, ...props }: React.ComponentProps<typeof KitDialogOverlay>) {
  return <KitDialogOverlay className={cn('cuelark-agent', className)} {...props} />;
}

type DialogContentProps = Omit<React.ComponentProps<typeof KitDialogContent>, 'showCloseButton'> & {
  /** Renders the close button. */
  showClose?: boolean;
  /** Decorative crop marks when enabled via `--cl-marks`. */
  marks?: boolean;
  /** No entrance animation: for surfaces opened from the keyboard many times a day (command palettes). */
  instant?: boolean;
};

function DialogContent({
  className,
  size = 'md',
  marks = true,
  showClose = true,
  instant = false,
  ref,
  ...props
}: DialogContentProps) {
  const mergedRef = useMergedRef(instant ? undefined : enter, ref);
  return (
    <KitDialogContent
      ref={mergedRef}
      size={size}
      showCloseButton={showClose}
      className={cn('cuelark-agent', marks && 'cue-marks', className)}
      {...props}
    />
  );
}

/** `divided` turns the footer into a muted tray under a dashed rule. */
function DialogFooter({
  className,
  divided = false,
  ...props
}: React.ComponentProps<typeof KitDialogFooter> & { divided?: boolean }) {
  return (
    <KitDialogFooter
      className={cn(divided && 'cue-dash-t -mx-6 -mb-6 mt-2 rounded-b-kb-dialog bg-muted/50 px-6 py-4', className)}
      {...props}
    />
  );
}

export {
  Dialog,
  DialogTrigger,
  DialogPortal,
  DialogClose,
  DialogOverlay,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
};
export type { DialogContentProps };
