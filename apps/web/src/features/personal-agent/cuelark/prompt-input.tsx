'use client';

import { ArrowUpIcon, SquareIcon } from 'lucide-react';
import * as React from 'react';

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
        'kb-glass-panel relative grid min-w-0 grid-cols-1 gap-2 rounded-kb-hero-panel p-2.5 transition-[border-color,box-shadow] duration-(--kb-dur-fast) ease-(--kb-ease-out) focus-within:border-kb-amber focus-within:ring-[3px] focus-within:ring-kb-ring data-[over]:border-kb-amber data-[over]:bg-kb-accent-soft/35',
        className,
      )}
      {...props}
    >
      <span
        data-slot="prompt-sweep"
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-4 top-0 h-0.5 rounded-full bg-kb-amber opacity-0"
      />
      {children}
      <textarea
        {...textarea}
        className={cn(
          'max-h-[184px] min-h-9 w-full resize-none bg-transparent px-2 py-1 text-[14px] leading-5 text-kb-ink caret-kb-amber max-md:text-base outline-none placeholder:text-kb-ink-3 [field-sizing:content]',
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
      <div className="flex min-w-0 flex-nowrap items-center gap-1.5">
        {toolbar}
        {busy && onStop && (
          <button
            type="button"
            onClick={onStop}
            aria-label={stopLabel}
            title={stopLabel}
            disabled={stopDisabled}
            className="relative grid size-8 shrink-0 cursor-pointer place-items-center rounded-full bg-kb-ink text-kb-on-primary outline-none transition-[transform,opacity] duration-(--kb-dur-fast) ease-(--kb-ease-out) focus-visible:ring-[3px] focus-visible:ring-kb-ring active:scale-[0.97] active:opacity-70 disabled:pointer-events-none disabled:opacity-45 pointer-coarse:after:absolute pointer-coarse:after:-inset-1.5 pointer-coarse:after:content-['']"
          >
            <span
              aria-hidden="true"
              className="absolute inset-0 animate-ping rounded-full bg-kb-amber/40 motion-reduce:hidden"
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
            className={cn(
              "relative inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-full border-[0.5px] border-kb-rim-flat bg-kb-glow text-[13px] font-semibold text-kb-on-glow shadow-[inset_0_0.5px_0_0_var(--kb-rim-top),var(--kb-shadow-glass-layer)] outline-none transition-[background-color,opacity,transform] duration-(--kb-dur-fast) ease-(--kb-ease-out) hover:bg-kb-glow-hover focus-visible:ring-[3px] focus-visible:ring-kb-ring active:scale-[0.97] active:opacity-70 disabled:pointer-events-none disabled:border-transparent disabled:bg-kb-well disabled:text-kb-ink-3 disabled:shadow-none pointer-coarse:after:absolute pointer-coarse:after:-inset-1.5 pointer-coarse:after:content-['']",
              !busy && sendLabel === '发送' ? 'min-w-8 px-2 @min-[320px]:px-3.5' : 'size-8 px-0',
            )}
          >
            {!busy && sendLabel === '发送' && (
              <span aria-hidden="true" className="hidden @min-[320px]:inline">
                发送
              </span>
            )}
            <ArrowUpIcon aria-hidden="true" className="size-4" />
          </button>
        )}
      </div>
    </form>
  );
}

export type { PromptInputProps };
export { PromptInput };
