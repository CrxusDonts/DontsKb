'use client';

import * as React from 'react';

import { gsap, motionScale } from './motion';
import { cn } from './utils';

type QueueProps = React.ComponentProps<'section'> & {
  items: ReadonlyArray<{ id: string }>;
  label: React.ReactNode;
};

function Queue({ items, label, className, children, ...props }: QueueProps) {
  const ref = React.useRef<HTMLUListElement>(null);
  const prev = React.useRef(items.map(i => i.id));

  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !motionScale(el)) return;
    Array.from(el.children).forEach(li => {
      const id = (li as HTMLElement).dataset.id!;
      if (!prev.current.includes(id))
        gsap.fromTo(li, { opacity: 0, y: 6 }, { opacity: 1, y: 0, duration: 0.3, ease: 'cue' });
    });
    prev.current = items.map(i => i.id);
  }, [items]);

  if (!items.length) return null;
  return (
    <section
      data-slot="queue"
      className={cn('grid gap-1.5 rounded-xl border border-dashed border-border bg-muted/30 p-2', className)}
      {...props}
    >
      <div className="flex items-center justify-between px-1">
        <span className="cue-label">{label}</span>
        <span className="font-mono text-[0.6875rem] text-muted-foreground">{items.length}</span>
      </div>
      <ul ref={ref} className="m-0 grid max-h-[min(24dvh,9rem)] list-none gap-1 overflow-y-auto p-0">
        {children}
      </ul>
    </section>
  );
}

export { Queue };
