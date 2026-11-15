import { usePrefersReducedMotion } from '@dontskb/ui/kit/motion';
import { AnimatePresence, motion, useIsPresent } from 'motion/react';
import { type ReactNode, useEffect, useRef } from 'react';
import { isImeComposing } from '../../../ui/ime';

export function CaptureContextSurface({
  showAgent,
  detail,
  agent,
  onBack,
}: {
  showAgent: boolean;
  detail: ReactNode;
  agent: ReactNode;
  onBack: () => void;
}) {
  const reduced = usePrefersReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  const wasAgent = useRef(showAgent);
  useEffect(() => {
    const frame =
      !showAgent && wasAgent.current
        ? requestAnimationFrame(() =>
            root.current?.querySelector<HTMLElement>('[data-capture-agent-trigger]')?.focus({ preventScroll: true }),
          )
        : 0;
    wasAgent.current = showAgent;
    return () => cancelAnimationFrame(frame);
  }, [showAgent]);
  return (
    <div
      ref={root}
      data-capture-context
      className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden"
      onKeyDown={event => {
        if (showAgent && event.key === 'Escape' && !event.defaultPrevented && !isImeComposing(event)) {
          const layer =
            event.target instanceof Element
              ? event.target.closest('[role="dialog"], [role="menu"], [role="listbox"]')
              : null;
          if (layer && layer.getAttribute('data-slot') !== 'sheet-content') return;
          event.preventDefault();
          event.stopPropagation();
          onBack();
        }
      }}
    >
      <motion.div
        initial={false}
        animate={
          showAgent
            ? { opacity: 0, x: reduced ? 0 : -6, transitionEnd: { display: 'none' } }
            : { display: 'flex', opacity: 1, x: 0 }
        }
        transition={{ duration: reduced ? 0 : 0.16, ease: [0.2, 0.8, 0.2, 1] }}
        aria-hidden={showAgent}
        inert={showAgent}
        className="flex min-h-0 min-w-0 flex-1 flex-col"
      >
        {detail}
      </motion.div>
      <AnimatePresence initial={false}>
        {showAgent && (
          <AgentLayer key="agent" reduced={reduced}>
            {agent}
          </AgentLayer>
        )}
      </AnimatePresence>
    </div>
  );
}

function AgentLayer({ children, reduced }: { children: ReactNode; reduced: boolean }) {
  const present = useIsPresent();
  return (
    <motion.div
      initial={{ opacity: 0, x: reduced ? 0 : 6 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: reduced ? 0 : 6 }}
      transition={{ duration: reduced ? 0 : 0.16, ease: [0.2, 0.8, 0.2, 1] }}
      inert={!present}
      aria-hidden={!present}
      className="absolute inset-0 flex min-h-0 min-w-0 flex-col bg-kb-surface"
    >
      {children}
    </motion.div>
  );
}
