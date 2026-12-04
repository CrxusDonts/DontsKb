'use client';

import {
  Select as KitSelect,
  SelectContent as KitSelectContent,
  SelectGroup as KitSelectGroup,
  SelectItem as KitSelectItem,
  SelectLabel as KitSelectLabel,
  SelectScrollDownButton as KitSelectScrollDownButton,
  SelectScrollUpButton as KitSelectScrollUpButton,
  SelectSeparator as KitSelectSeparator,
  SelectTrigger as KitSelectTrigger,
  SelectValue as KitSelectValue,
} from '@dontskb/ui/kit/select';
import type * as React from 'react';

import { enterChildren, motionScale, popIn, useMergedRef } from './motion';
import { cn } from './utils';

const Select = KitSelect;
const SelectGroup = KitSelectGroup;
const SelectValue = KitSelectValue;
const SelectItem = KitSelectItem;
const SelectSeparator = KitSelectSeparator;
const SelectScrollUpButton = KitSelectScrollUpButton;
const SelectScrollDownButton = KitSelectScrollDownButton;

function SelectTrigger({
  className,
  size = 'md',
  ...props
}: Omit<React.ComponentProps<typeof KitSelectTrigger>, 'size'> & { size?: 'sm' | 'md' | 'lg' }) {
  return (
    <KitSelectTrigger
      size={size === 'sm' ? 'sm' : 'default'}
      className={cn(size === 'lg' && 'h-ctl-lg text-[0.9375rem]', className)}
      {...props}
    />
  );
}

/** Opens with a spring from the trigger, then the first options cascade in. */
function enter(node: HTMLElement | null) {
  if (!node || node.dataset.entered !== undefined) return;
  popIn(node);
  node.dataset.entered = '';
  const scale = motionScale(node);
  if (!scale) return;
  const items = Array.from(node.querySelectorAll('[data-slot="select-item"]')).slice(0, 8);
  enterChildren(items, { opacity: 0, y: -4 * scale }, { duration: 0.25, stagger: 0.02, delay: 0.03 });
}

function SelectContent({ className, ref, ...props }: React.ComponentProps<typeof KitSelectContent>) {
  const mergedRef = useMergedRef(enter, ref);
  return <KitSelectContent ref={mergedRef} className={cn('cuelark-agent', className)} {...props} />;
}

function SelectLabel({ className, ...props }: React.ComponentProps<typeof KitSelectLabel>) {
  return <KitSelectLabel className={cn('cue-label px-2 pt-2 pb-1', className)} {...props} />;
}

export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectScrollDownButton,
  SelectScrollUpButton,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
};
