'use client';

import { TooltipProvider as KitTooltipProvider } from '@dontskb/ui/kit/tooltip';
import { Tooltip as TooltipPrimitive } from 'radix-ui';
import * as React from 'react';

import { popIn, useMergedRef } from './motion';
import { cn } from './utils';

const HasTooltipProviderContext = React.createContext(false);

function TooltipProvider({
  delayDuration = 150,
  skipDelayDuration = 300,
  children,
  ...props
}: React.ComponentProps<typeof KitTooltipProvider>) {
  return (
    <HasTooltipProviderContext.Provider value={true}>
      <KitTooltipProvider delayDuration={delayDuration} skipDelayDuration={skipDelayDuration} {...props}>
        {children}
      </KitTooltipProvider>
    </HasTooltipProviderContext.Provider>
  );
}

/**
 * Relies on the nearest outer `TooltipProvider` so adjacent toolbar buttons share skip-delay.
 * Falls back to a local provider only when rendered standalone (e.g. isolated unit tests).
 */
function Tooltip(props: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  const hasProvider = React.useContext(HasTooltipProviderContext);
  const root = <TooltipPrimitive.Root data-slot="tooltip" {...props} />;
  return hasProvider ? root : <TooltipProvider>{root}</TooltipProvider>;
}

function TooltipTrigger(props: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />;
}

type TooltipContentProps = React.ComponentProps<typeof TooltipPrimitive.Content> & {
  /** A keyboard shortcut shown after the label, e.g. `"⌘B"`. */
  kbd?: React.ReactNode;
};

function TooltipContent({ className, sideOffset = 6, kbd, children, ref, ...props }: TooltipContentProps) {
  const mergedRef = useMergedRef(popIn, ref);
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        ref={mergedRef}
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        className={cn(
          'cuelark-agent',
          'z-50 inline-flex w-fit max-w-xs origin-(--radix-tooltip-content-transform-origin) items-center gap-2 rounded-full border border-transparent bg-kb-float-bg px-3 py-1 font-kb-ui text-[12px] font-medium text-balance text-kb-float-fg shadow-kb-overlay dark:border-kb-rim-flat forced-colors:border-current',
          'duration-100 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95',
          className,
        )}
        {...props}
      >
        {children}
        {kbd != null && (
          <kbd data-slot="kbd" className="cue-kbd -me-1 border-0 bg-kb-float-fg/15 text-kb-float-fg/90 shadow-none">
            {kbd}
          </kbd>
        )}
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  );
}

export type { TooltipContentProps };
export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger };
