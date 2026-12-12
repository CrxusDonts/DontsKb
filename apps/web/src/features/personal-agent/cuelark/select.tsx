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

function SelectContent({ className, ...props }: React.ComponentProps<typeof KitSelectContent>) {
  return <KitSelectContent className={cn('cuelark-agent', className)} {...props} />;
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
