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

import { cn } from './utils';

const Dialog = KitDialog;
const DialogTrigger = KitDialogTrigger;
const DialogClose = KitDialogClose;
const DialogHeader = KitDialogHeader;
const DialogFooter = KitDialogFooter;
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
  /** No entrance animation: for surfaces opened from the keyboard many times a day (command palettes). */
  instant?: boolean;
};

function DialogContent({ className, size = 'md', showClose = true, instant = false, ...props }: DialogContentProps) {
  return (
    <KitDialogContent
      size={size}
      showCloseButton={showClose}
      className={cn('cuelark-agent', instant && 'data-[state=open]:transition-none!', className)}
      {...props}
    />
  );
}

export type { DialogContentProps };
export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
};
