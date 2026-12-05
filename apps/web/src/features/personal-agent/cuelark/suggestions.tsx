'use client';

import * as React from 'react';

import { enterChildren, motionScale } from './motion';
import { cn } from './utils';

/** A row of follow-up prompts that scrolls sideways on small screens, fading at the edges; chips arrive in a stagger. */
function Suggestions({ className, children, ...props }: React.ComponentProps<'div'>) {
  const ref = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (el && motionScale(el)) enterChildren(el.children, { opacity: 0, y: 6 }, { stagger: 0.05, duration: 0.3 });
  }, []);
  return (
    <div
      ref={ref}
      data-slot="suggestions"
      className={cn(
        'flex gap-2 overflow-x-auto pb-1 [mask-image:linear-gradient(to_right,black_calc(100%-24px),transparent)] [scrollbar-width:none]',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

function Suggestion({ className, children, ...props }: React.ComponentProps<'button'>) {
  return (
    <button
      type="button"
      data-slot="suggestion"
      className={cn(
        'kb-glass-chrome inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-4 text-[13.5px] font-medium whitespace-nowrap text-kb-ink outline-none transition-[background-color,opacity,transform] duration-(--kb-dur-fast) ease-(--kb-ease-out) hover:bg-kb-surface/90 dark:hover:bg-kb-well/85 focus-visible:ring-[3px] focus-visible:ring-kb-ring active:scale-[0.97] active:opacity-70 disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-3.5 [&_svg]:text-kb-ink-2',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export { Suggestion, Suggestions };
