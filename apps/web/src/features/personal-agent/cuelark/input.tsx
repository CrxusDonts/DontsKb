'use client';

import { Input as KitInput } from '@dontskb/ui/kit/input';
import { cva } from 'class-variance-authority';
import * as React from 'react';

import { motionScale, useAttributeCue, useMergedRef, waapiAnimate } from './motion';
import { cn } from './utils';

const fieldVariants = cva(
  'w-full min-w-0 rounded-kb-control border border-kb-line/85 bg-kb-surface text-sm text-kb-fg shadow-[0_1px_2px_rgb(24_22_18/0.025)] transition-[border-color,box-shadow] duration-150 ease-cue',
  {
    variants: {
      size: {
        sm: 'h-ctl-sm px-2.5 text-[0.8125rem]',
        md: 'h-ctl-md px-3',
        lg: 'h-ctl-lg px-3.5 text-[0.9375rem]',
      },
    },
    defaultVariants: { size: 'md' },
  },
);

type InputProps = Omit<React.ComponentProps<'input'>, 'size'> & {
  size?: 'sm' | 'md' | 'lg';
  /** Content before the text, e.g. an icon or a `https://` prefix. Wraps the input in a field group. */
  leading?: React.ReactNode;
  /** Content after the text, e.g. a unit, a `<kbd>` hint or an icon button. */
  trailing?: React.ReactNode;
};

/**
 * A text input built on `@dontskb/ui/kit/input`. With `leading` or `trailing`, `className` styles the surrounding
 * field group and the `<input>` itself stays borderless inside it. When `aria-invalid` turns on, the field shakes.
 */
function Input({ className, type = 'text', size = 'md', leading, trailing, ref, ...props }: InputProps) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const mergedRef = useMergedRef(inputRef, ref);

  useAttributeCue(inputRef, 'aria-invalid', (value, input) => {
    const scale = motionScale(input);
    if (!scale || value !== 'true') return;
    const field = input.closest<HTMLElement>('[data-slot="input-group"]') ?? input;
    waapiAnimate(
      field,
      [
        { transform: 'translateX(0)' },
        { transform: `translateX(${-5 * scale}px)` },
        { transform: `translateX(${4 * scale}px)` },
        { transform: `translateX(${-2 * scale}px)` },
        { transform: `translateX(${1 * scale}px)` },
        { transform: 'translateX(0)' },
      ],
      { duration: 420, easing: 'linear' },
      scale,
    );
  });

  if (leading == null && trailing == null) {
    return (
      <KitInput
        ref={mergedRef}
        type={type}
        className={cn(
          size === 'sm' && 'h-ctl-sm px-2.5 text-[0.8125rem] max-md:text-base',
          size === 'md' && 'h-ctl-md px-3 text-sm max-md:text-base',
          size === 'lg' && 'h-ctl-lg px-3.5 text-[0.9375rem] max-md:text-base',
          className,
        )}
        {...props}
      />
    );
  }

  return (
    <div
      data-slot="input-group"
      className={cn(
        fieldVariants({ size }),
        'flex cursor-text items-center gap-2 pointer-coarse:min-h-11',
        'has-[input:focus-visible]:border-kb-control has-[input:focus-visible]:ring-[3px] has-[input:focus-visible]:ring-kb-ring',
        'has-[input[aria-invalid=true]]:border-kb-danger',
        'has-[input:disabled]:cursor-not-allowed has-[input:disabled]:opacity-50',
        className,
      )}
    >
      {leading != null && <InputAddon>{leading}</InputAddon>}
      <input
        ref={mergedRef}
        data-slot="input"
        type={type}
        className="h-full w-full min-w-0 flex-1 bg-transparent max-md:text-base outline-none placeholder:text-kb-fg-faint disabled:cursor-not-allowed"
        {...props}
      />
      {trailing != null && <InputAddon>{trailing}</InputAddon>}
    </div>
  );
}

function InputAddon({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot="input-addon"
      className={cn(
        "flex shrink-0 items-center gap-1 text-muted-foreground select-none [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    />
  );
}

export { Input, InputAddon, fieldVariants };
export type { InputProps };
