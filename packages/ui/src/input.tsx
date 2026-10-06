/** Adapted from BeUI input (MIT, beui/LICENSE); DOM events and autocomplete retained. */
import { twMerge } from 'tailwind-merge';
import type { ComponentProps } from 'react';

export const inputClassName =
  'box-border min-h-10 w-full min-w-0 rounded-lg border border-solid border-control bg-raised px-3 py-2 text-sm max-sm:text-base text-foreground placeholder:text-subtle hover:border-strong focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus transition-colors disabled:bg-panel disabled:opacity-50 aria-invalid:border-danger pointer-coarse:min-h-11';
export function Input({ className = '', ...props }: ComponentProps<'input'>) {
  return <input {...props} className={twMerge(`${inputClassName} ${className}`)} />;
}
