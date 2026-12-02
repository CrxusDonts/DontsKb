'use client';

import { ChevronDownIcon } from 'lucide-react';
import * as React from 'react';

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './collapsible';
import { Spinner } from './spinner';
import { TextShimmer } from './text-shimmer';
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
 * A model's thinking, shown as it happens and tucked away when it is done: "Thinking…" shimmers next to the
 * crop-mark spinner. After streaming ends the reader can reopen the trace.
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
            <Spinner size="sm" className="text-foreground" label="正在思考" />
            <TextShimmer className="font-medium">{label}</TextShimmer>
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
        <div className="max-h-48 whitespace-pre-wrap overflow-y-auto border-s-2 border-dashed border-border ps-4 text-sm leading-relaxed text-muted-foreground [mask-image:linear-gradient(transparent,black_12px,black_calc(100%-12px),transparent)] [&>*+*]:mt-2">
          {children}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

export type { ReasoningProps };
export { Reasoning };
