import type { ComponentProps } from 'react';
import { cn } from './cn';

export function Kbd({ className, ...props }: ComponentProps<'kbd'>) {
  return (
    <kbd
      data-slot="kbd"
      className={cn(
        'pointer-events-none inline-flex h-5 w-fit min-w-5 select-none items-center justify-center gap-1 rounded-kb-control bg-kb-subtle px-1 font-kb-ui text-[11px] font-medium text-kb-fg-muted [&_svg]:size-3',
        className,
      )}
      {...props}
    />
  );
}
