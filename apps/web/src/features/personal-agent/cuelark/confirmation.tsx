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
        'kb-glass-panel grid w-full min-w-0 grid-cols-1 gap-3 rounded-[16px] p-4.5 text-kb-ink data-[risk=high]:border-kb-danger/35',
        className,
      )}
      {...props}
    >
      <div className="flex min-w-0 items-start gap-3">
        <span
          aria-hidden="true"
          className={cn(
            'mt-0.5 flex w-6 shrink-0 items-center justify-center',
            risk === 'high' ? 'text-kb-danger' : 'text-kb-amber',
          )}
        >
          <Icon className="size-[18px]" />
        </span>
        <div className="grid min-w-0 grid-cols-1 flex-1 gap-0.5">
          <h3 className="m-0 break-words [overflow-wrap:anywhere] text-[15px] font-semibold text-kb-ink">{title}</h3>
          {description && (
            <p className="m-0 break-words [overflow-wrap:anywhere] text-[13.5px] text-kb-ink-2">{description}</p>
          )}
        </div>
        {indicator}
      </div>
      {children}
    </div>
  );
}

export type { ConfirmationProps };
export { Confirmation };
