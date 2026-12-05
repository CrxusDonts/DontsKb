'use client';

import { Spinner } from '@dontskb/ui/kit/spinner';
import { ChevronDownIcon } from 'lucide-react';
import * as React from 'react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './collapsible';
import { cn } from './utils';

type ReasoningProps = Omit<React.ComponentProps<typeof Collapsible>, 'children'> & {
  /** True while the model is still thinking. */
  streaming?: boolean;
  /** Seconds reported by the server, if known. */
  duration?: number;
  /** Status line while streaming. */
  label?: string;
  children?: React.ReactNode;
};

/**
 * Streams the public reasoning summary and keeps it available to reopen after streaming ends.
 */
function Reasoning({
  streaming = false,
  duration,
  label = '正在思考…',
  className,
  children,
  open: openProp,
  onOpenChange,
  ...props
}: ReasoningProps) {
  const [open, setOpen] = React.useState(streaming);
  const isOpen = openProp ?? open;
  React.useEffect(() => {
    setOpen(streaming);
  }, [streaming]);

  return (
    <Collapsible
      data-slot="reasoning"
      open={isOpen}
      onOpenChange={o => {
        setOpen(o);
        onOpenChange?.(o);
      }}
      className={cn('grid min-w-0 grid-cols-1 gap-2', className)}
      {...props}
    >
      <CollapsibleTrigger
        data-slot="reasoning-trigger"
        className="group/reasoning flex w-fit min-w-0 max-w-full cursor-pointer items-center gap-1.5 rounded-full px-1 py-0.5 text-xs outline-none focus-visible:ring-[3px] focus-visible:ring-kb-ring"
      >
        {streaming ? (
          <>
            <Spinner className="shrink-0 text-kb-amber" />
            <span role="status" className="min-w-0 truncate font-medium text-kb-ink-2">
              {label}
            </span>
          </>
        ) : (
          <>
            <span className="min-w-0 truncate font-medium text-kb-ink-2 transition-colors group-hover/reasoning:text-kb-ink">
              思考过程
            </span>
            {duration != null && <span className="kb-tabular shrink-0 text-kb-ink-3">{duration} 秒</span>}
          </>
        )}
        <ChevronDownIcon className="size-3.5 shrink-0 text-kb-ink-3 transition-transform duration-200 ease-cue group-data-[state=open]/reasoning:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent className="min-w-0">
        <div className="max-h-48 min-w-0 overflow-y-auto whitespace-pre-wrap break-words [overflow-wrap:anywhere] border-s-[0.5px] border-kb-hairline ps-4 text-sm leading-relaxed text-kb-ink-2 [&>*+*]:mt-2">
          {children}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

export type { ReasoningProps };
export { Reasoning };
