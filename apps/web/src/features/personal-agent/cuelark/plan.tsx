'use client';

import * as React from 'react';

import { enterOnce } from './motion';

import { cn } from './utils';

type PlanProps = Omit<React.ComponentProps<'section'>, 'title'> & {
  title?: string;
  text: string;
};

function Plan({ title = '工作计划', text, className, ...props }: PlanProps) {
  const ref = React.useRef<HTMLElement>(null);
  React.useLayoutEffect(() => {
    enterOnce(ref.current, s => ({ opacity: 0, y: 10 * s }), { duration: 0.4 });
  }, []);
  return (
    <section
      ref={ref}
      data-slot="plan"
      aria-label={title}
      className={cn(
        'kb-glass-panel relative grid min-w-0 grid-cols-1 gap-3 rounded-kb-panel p-4.5 text-kb-ink',
        className,
      )}
      {...props}
    >
      <h3 className="cue-label">{title}</h3>
      <div className="min-w-0 whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm leading-relaxed">
        {text}
      </div>
    </section>
  );
}

export { Plan };
