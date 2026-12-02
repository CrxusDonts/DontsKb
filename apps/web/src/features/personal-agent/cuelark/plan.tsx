'use client';

import * as React from 'react';

import { enterOnce, marksIn, motionScale } from './motion';

import { cn } from './utils';

type PlanProps = Omit<React.ComponentProps<'section'>, 'title'> & {
  title?: string;
  text: string;
};

function Plan({ title = '工作计划', text, className, ...props }: PlanProps) {
  const ref = React.useRef<HTMLElement>(null);
  React.useLayoutEffect(() => {
    const el = ref.current;
    enterOnce(el, s => ({ opacity: 0, y: 10 * s }), { duration: 0.4 });
    if (el && motionScale(el)) marksIn(el);
  }, []);
  return (
    <section
      ref={ref}
      data-slot="plan"
      aria-label={title}
      className={cn(
        'cue-marks relative grid gap-3 rounded-2xl border border-border bg-card p-4 shadow-raised',
        className,
      )}
      {...props}
    >
      <h3 className="cue-label">{title}</h3>
      <div className="whitespace-pre-wrap break-words text-sm leading-relaxed">{text}</div>
    </section>
  );
}

export { Plan };
