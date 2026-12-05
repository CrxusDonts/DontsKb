'use client';

import { HoverCard as HoverCardPrimitive } from 'radix-ui';
import type * as React from 'react';
import { popIn, useMergedRef } from './motion';
import { cn } from './utils';

function HoverCard({
  openDelay = 200,
  closeDelay = 120,
  ...props
}: React.ComponentProps<typeof HoverCardPrimitive.Root>) {
  return <HoverCardPrimitive.Root data-slot="hover-card" openDelay={openDelay} closeDelay={closeDelay} {...props} />;
}

function HoverCardTrigger(props: React.ComponentProps<typeof HoverCardPrimitive.Trigger>) {
  return <HoverCardPrimitive.Trigger data-slot="hover-card-trigger" {...props} />;
}

function HoverCardContent({
  className,
  align = 'center',
  sideOffset = 6,
  ref,
  ...props
}: React.ComponentProps<typeof HoverCardPrimitive.Content>) {
  const mergedRef = useMergedRef(popIn, ref);
  return (
    <HoverCardPrimitive.Portal>
      <HoverCardPrimitive.Content
        ref={mergedRef}
        data-slot="hover-card-content"
        align={align}
        sideOffset={sideOffset}
        className={cn(
          'cuelark-agent kb-glass-chrome [--kb-elevation:var(--kb-shadow-overlay)]',
          'z-50 w-72 origin-(--radix-hover-card-content-transform-origin) rounded-kb-panel p-4 font-kb-ui text-kb-ink outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95',
          className,
        )}
        {...props}
      />
    </HoverCardPrimitive.Portal>
  );
}

export { HoverCard, HoverCardContent, HoverCardTrigger };
