'use client';

import type * as React from 'react';

import { cn } from './utils';

type QueueProps = React.ComponentProps<'section'> & {
  items: ReadonlyArray<{ id: string }>;
  label: React.ReactNode;
};

function Queue({ items, label, className, children, ...props }: QueueProps) {
  if (!items.length) return null;
  return (
    <section
      data-slot="queue"
      className={cn('kb-glass-panel grid min-w-0 grid-cols-1 gap-1.5 rounded-kb-tile p-2.5', className)}
      {...props}
    >
      <div className="flex items-center justify-between px-1">
        <span className="cue-label">{label}</span>
        <span className="font-mono text-[0.6875rem] text-muted-foreground">{items.length}</span>
      </div>
      <ul className="m-0 grid min-w-0 grid-cols-1 max-h-[min(24dvh,9rem)] list-none gap-1 overflow-x-hidden overflow-y-auto p-0">
        {children}
      </ul>
    </section>
  );
}

export { Queue };
