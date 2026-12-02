'use client';

import { ShieldAlertIcon, ShieldQuestionIcon } from 'lucide-react';
import * as React from 'react';

import { enterOnce } from './motion';
import { cn } from './utils';

type ConfirmationProps = Omit<React.ComponentProps<'div'>, 'title'> & {
  title: React.ReactNode;
  description?: React.ReactNode;
  indicator?: React.ReactNode;
  risk?: 'low' | 'high';
};

/** Business actions and their durable receipts come from the owning proposal. */
function Confirmation({
  title,
  description,
  indicator,
  risk = 'low',
  className,
  children,
  ...props
}: ConfirmationProps) {
  const enter = React.useCallback(
    (node: HTMLDivElement | null) => enterOnce(node, s => ({ opacity: 0, y: 8 * s, scale: 0.98 }), { duration: 0.35 }),
    [],
  );
  const Icon = risk === 'high' ? ShieldAlertIcon : ShieldQuestionIcon;
  return (
    <div
      ref={enter}
      role="group"
      aria-label="待处理事项"
      data-slot="confirmation"
      data-risk={risk}
      className={cn(
        'grid gap-3 rounded-2xl border border-border bg-card p-4 shadow-raised data-[risk=high]:border-destructive/30',
        className,
      )}
      {...props}
    >
      <div className="flex gap-3">
        <span
          className={cn(
            'grid size-8 shrink-0 place-items-center rounded-lg',
            risk === 'high' ? 'bg-destructive/10 text-destructive' : 'bg-muted',
          )}
        >
          <Icon className="size-4" />
        </span>
        <div className="grid min-w-0 flex-1 gap-0.5">
          <h3 className="m-0 break-words text-sm font-medium">{title}</h3>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
        {indicator}
      </div>
      {children}
    </div>
  );
}

export type { ConfirmationProps };
export { Confirmation };
