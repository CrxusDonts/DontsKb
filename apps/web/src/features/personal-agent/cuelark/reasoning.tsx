'use client';

import { ChevronDownIcon } from 'lucide-react';
import * as React from 'react';

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './collapsible';
import { Spinner } from '@dontskb/ui/kit/spinner';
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
      className={cn('grid gap-2', className)}
      {...props}
    >
      <CollapsibleTrigger
        data-slot="reasoning-trigger"
        className="group/reasoning flex w-fit items-center gap-2 rounded-md text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        {streaming ? (
          <>
            <Spinner className="text-foreground" />
            <span role="status" className="font-medium">
              {label}
            </span>
          </>
        ) : (
          <>
            <span className="font-medium">思考过程</span>
            {duration != null && <span className="text-muted-foreground">{duration} 秒</span>}
          </>
        )}
        <ChevronDownIcon className="size-4 text-muted-foreground transition-transform duration-200 ease-cue group-data-[state=open]/reasoning:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="max-h-48 whitespace-pre-wrap overflow-y-auto border-s-2 border-dashed border-border ps-4 text-sm leading-relaxed text-muted-foreground [&>*+*]:mt-2">
          {children}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

export type { ReasoningProps };
export { Reasoning };
