'use client';

import * as React from 'react';
import { ArrowUpIcon, SquareIcon } from 'lucide-react';

import { EASE_CUE, waapiAnimate } from './motion';
import { cn } from './utils';

type PromptInputProps = Omit<React.ComponentProps<'form'>, 'onSubmit'> & {
  textarea: React.ComponentPropsWithRef<'textarea'>;
  onSubmit: (refocus: boolean) => void;
  busy: boolean;
  onStop: (() => void) | undefined;
  stopDisabled: boolean;
  stopLabel: string;
  canSend: boolean;
  showSend: boolean;
  sendLabel: string;
  toolbar: React.ReactNode;
};

function PromptInput({
  textarea,
  onSubmit,
  busy,
  stopLabel,
  onStop,
  stopDisabled,
  sendLabel,
  showSend,
  canSend,
  toolbar,
  children,
  className,
  ...props
}: PromptInputProps) {
  const form = React.useRef<HTMLFormElement>(null);
  function send(refocus: boolean) {
    if (!canSend) return;
    onSubmit(refocus);
    const line = form.current?.querySelector('[data-slot="prompt-sweep"]');
    if (line && form.current) {
      waapiAnimate(
        line,
        [
          { transform: 'scaleX(0)', transformOrigin: 'left', opacity: 1, offset: 0 },
          { transform: 'scaleX(1)', transformOrigin: 'left', opacity: 1, offset: 0.625 },
          { transform: 'scaleX(1)', transformOrigin: 'left', opacity: 0, offset: 1 },
        ],
        { duration: 800, easing: EASE_CUE },
      );
    }
  }

  return (
    <form
      ref={form}
      data-slot="prompt-input"
      onSubmit={e => {
        e.preventDefault();
        send(!!(e.nativeEvent as SubmitEvent).submitter);
      }}
      className={cn(
        'relative grid gap-1.5 rounded-2xl border border-input bg-card p-2 shadow-raised transition-[border-color,box-shadow] duration-150 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/20 data-[over]:border-ring data-[over]:bg-signal/5',
        className,
      )}
      {...props}
    >
      <span
        data-slot="prompt-sweep"
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-0.5 bg-signal opacity-0"
      />
      {children}
      <textarea
        {...textarea}
        className={cn(
          'max-h-[184px] min-h-8 w-full resize-none bg-transparent px-2 py-1 text-sm leading-5 max-md:text-base outline-none placeholder:text-muted-foreground/80 [field-sizing:content]',
          textarea.className,
        )}
        onKeyDown={event => {
          textarea.onKeyDown?.(event);
          if (
            event.defaultPrevented ||
            event.isPropagationStopped() ||
            event.nativeEvent.isComposing ||
            event.nativeEvent.keyCode === 229
          )
            return;
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            send(false);
          }
        }}
      />
      <div className="flex min-w-0 flex-nowrap items-center gap-1">
        {toolbar}
        {busy && onStop && (
          <button
            type="button"
            onClick={onStop}
            aria-label={stopLabel}
            title={stopLabel}
            disabled={stopDisabled}
            className="relative grid size-8 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-95 pointer-coarse:after:absolute pointer-coarse:after:-inset-1.5 pointer-coarse:after:content-['']"
          >
            <span
              aria-hidden="true"
              className="absolute inset-0 animate-ping rounded-full bg-signal/40 motion-reduce:hidden"
            />
            <SquareIcon className="relative size-3 fill-current" />
          </button>
        )}
        {showSend && (
          <button
            type="submit"
            disabled={!canSend}
            aria-label={sendLabel}
            title={sendLabel}
            className="relative grid size-8 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground outline-none transition-[opacity,scale] duration-150 focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-95 disabled:opacity-30 pointer-coarse:after:absolute pointer-coarse:after:-inset-1.5 pointer-coarse:after:content-['']"
          >
            <ArrowUpIcon className="size-4" />
          </button>
        )}
      </div>
    </form>
  );
}

export { PromptInput };
export type { PromptInputProps };
