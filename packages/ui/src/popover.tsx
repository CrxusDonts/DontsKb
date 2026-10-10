/** BeUI popover surface; positioning stays with Floating UI and editor bookmarks. */
import type { ComponentProps } from 'react';
import { twMerge } from 'tailwind-merge';

export function PopoverSurface({ className, onKeyDown, ...props }: ComponentProps<'div'>) {
  return (
    <div
      {...props}
      role="dialog"
      className={twMerge(
        'z-40 box-border rounded-xl border border-solid surface-glass p-4 text-sm text-foreground',
        className,
      )}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        onKeyDown?.(event);
        if (event.key === 'Escape' && event.defaultPrevented) event.stopPropagation();
      }}
    />
  );
}
