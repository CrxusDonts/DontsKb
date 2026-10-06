/** BeUI context-menu item and navigation adapted for existing feature controllers. */
import type { ComponentProps } from 'react';
import { twMerge } from 'tailwind-merge';

export function MenuSurface({ className, onKeyDown, ...props }: ComponentProps<'div'>) {
  return (
    <div
      {...props}
      role="menu"
      className={twMerge(
        'z-[110] grid min-w-48 max-w-[calc(100vw-1rem)] overflow-auto rounded-xl border border-solid border-subtle bg-raised p-1 text-sm text-foreground shadow-[var(--shadow-overlay)]',
        className,
      )}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        onKeyDown?.(event);
        if (event.defaultPrevented) return;
        const items = Array.from(
          event.currentTarget.querySelectorAll<HTMLElement>(
            '[role="menuitem"]:not(:disabled):not([aria-disabled="true"])',
          ),
        );
        if (!items.length) return;
        if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
          event.preventDefault();
          event.stopPropagation();
          const index = items.indexOf(document.activeElement as HTMLElement);
          const next =
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? items.length - 1
                : (index + (event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
          items[next]?.focus();
        }
      }}
    />
  );
}

export function MenuItem({ className, ...props }: ComponentProps<'button'>) {
  return (
    <button
      {...props}
      type="button"
      role="menuitem"
      className={twMerge(
        'flex min-h-9 w-full items-center gap-2 rounded-lg border-0 bg-transparent px-3 py-2 text-left text-sm text-foreground hover:bg-hover focus-visible:bg-hover focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus disabled:opacity-50 pointer-coarse:min-h-11 max-[719px]:min-h-11',
        className,
      )}
    />
  );
}
