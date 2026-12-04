'use client';

import { Textarea as KitTextarea } from '@dontskb/ui/kit/textarea';
import * as React from 'react';

import { cn } from './utils';

type TextareaProps = React.ComponentProps<'textarea'> & {
  /** Grows with its content (CSS `field-sizing: content`), between `min-h` and `max-h` you set. */
  autoGrow?: boolean;
  /** Shows a live character count; with `maxLength` it reads `12 / 280` and warns near the limit. */
  showCount?: boolean;
};

function Textarea({
  className,
  autoGrow = false,
  showCount = false,
  maxLength,
  onChange,
  value,
  defaultValue,
  ...props
}: TextareaProps) {
  const [length, setLength] = React.useState(() => String(value ?? defaultValue ?? '').length);
  const current = value !== undefined ? String(value).length : length;
  const near = maxLength ? current / maxLength >= 0.9 : false;

  const textarea = (
    <KitTextarea
      maxLength={maxLength}
      value={value}
      defaultValue={defaultValue}
      onChange={e => {
        setLength(e.target.value.length);
        onChange?.(e);
      }}
      className={cn(
        'min-h-20 text-sm',
        autoGrow ? '[field-sizing:content] resize-none' : '[field-sizing:fixed]',
        showCount && 'pb-7',
        !showCount && className,
      )}
      {...props}
    />
  );

  if (!showCount) return textarea;

  return (
    <div data-slot="textarea-group" className={cn('relative w-full', className)}>
      {textarea}
      <span
        data-slot="textarea-count"
        aria-live="polite"
        className={cn(
          'pointer-events-none absolute end-2.5 bottom-2 font-mono text-[0.6875rem] text-muted-foreground tabular-nums',
          near && 'text-warning',
        )}
      >
        {current}
        {maxLength ? ` / ${maxLength}` : ''}
      </span>
    </div>
  );
}

export { Textarea };
export type { TextareaProps };
