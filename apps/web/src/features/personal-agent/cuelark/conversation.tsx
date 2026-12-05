'use client';

import { ArrowDownIcon } from 'lucide-react';
import * as React from 'react';

import { EASE_CUE, motionScale, waapiAnimate } from './motion';
import { cn } from './utils';

type ConversationContext = { atBottom: boolean; scrollToBottom: () => void };
const Ctx = React.createContext<ConversationContext>({ atBottom: true, scrollToBottom: () => {} });

/**
 * A chat transcript that sticks to the latest message while it streams, but lets go the moment you scroll up to
 * read; a "Latest" pill then offers the way back. Edges fade so text never cuts off hard.
 */
type ConversationProps = React.ComponentProps<'div'> & {
  hasMessages: boolean;
  viewport: React.ComponentPropsWithRef<'div'>;
  atBottom: boolean;
  scrollToBottom: () => void;
};

function Conversation({
  viewport,
  hasMessages,
  atBottom,
  scrollToBottom,
  className,
  children,
  ...props
}: ConversationProps) {
  return (
    <Ctx.Provider value={{ atBottom, scrollToBottom }}>
      <div data-slot="conversation" className={cn('relative flex min-h-0 min-w-0 flex-col', className)}>
        <div
          {...viewport}
          role="log"
          aria-live="polite"
          className={cn(
            'min-h-0 min-w-0 w-full flex-auto overflow-x-hidden overflow-y-auto',
            atBottom && '[mask-image:linear-gradient(transparent,black_16px)]',
          )}
          {...props}
        >
          {children}
        </div>
        {!atBottom && (
          <div className="pointer-events-none absolute right-3 bottom-2 z-10 flex justify-end">
            <ConversationScrollButton />
          </div>
        )}
      </div>
    </Ctx.Provider>
  );
}

function ConversationContent({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div data-slot="conversation-content" className={cn('grid min-w-0 grid-cols-1 gap-6 p-4', className)} {...props} />
  );
}

function ConversationScrollButton() {
  const { atBottom, scrollToBottom } = React.useContext(Ctx);
  const ref = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    const el = ref.current;
    if (!el || atBottom) return;
    const s = motionScale(el);
    const animation = waapiAnimate(
      el,
      [
        { opacity: 0, transform: `translateY(${8 * s}px)` },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 250, easing: EASE_CUE },
      s,
    );
    return () => {
      animation?.cancel();
    };
  }, [atBottom]);
  if (atBottom) return null;
  return (
    <button
      ref={ref}
      type="button"
      onClick={scrollToBottom}
      className="kb-glass-chrome pointer-events-auto relative flex h-8 shrink-0 cursor-pointer self-center items-center justify-center gap-1 rounded-full px-3 text-xs font-medium text-kb-ink outline-none transition-[transform,opacity] duration-(--kb-dur-fast) hover:bg-kb-surface/90 focus-visible:ring-[3px] focus-visible:ring-kb-ring active:scale-[0.97] active:opacity-70 pointer-coarse:after:absolute pointer-coarse:after:-inset-1.5 pointer-coarse:after:content-['']"
    >
      <ArrowDownIcon className="size-3.5" /> 回到最新
    </button>
  );
}

export { Conversation, ConversationContent };
