import type { ComponentProps } from 'react';
import { twMerge } from 'tailwind-merge';
import { inputClassName } from './input';

export function Textarea({
  className,
  variant = 'default',
  ...props
}: ComponentProps<'textarea'> & { variant?: 'default' | 'plain' }) {
  return (
    <textarea
      {...props}
      className={twMerge(
        variant === 'default' && inputClassName,
        variant === 'default' && 'min-h-24 resize-y text-base leading-6',
        className,
      )}
    />
  );
}
