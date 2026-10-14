// Adapted from BeUI PromptInput: controlled native events/ref and composable actions.

import { ArrowUpIcon, StopIcon } from '@phosphor-icons/react';
import { type ReactNode, type Ref, type TextareaHTMLAttributes, useCallback, useLayoutEffect, useRef } from 'react';
import { Button } from '../../button';
import { cn } from '../utils';
export interface PromptInputProps
  extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'onSubmit' | 'children' | 'value' | 'defaultValue'> {
  value: string;
  textareaRef: Ref<HTMLTextAreaElement>;
  onSubmit: () => void;
  sending: boolean;
  submitOnEnter?: boolean;
  canSend: boolean;
  onStop?: (() => void) | undefined;
  context?: ReactNode;
  actions?: ReactNode;
  modelControl?: ReactNode;
  note?: ReactNode;
}
export function PromptInput({
  value,
  textareaRef,
  onSubmit,
  sending,
  submitOnEnter = true,
  canSend,
  onStop,
  context,
  actions,
  modelControl,
  note,
  className,
  onKeyDown,
  ...props
}: PromptInputProps) {
  const input = useRef<HTMLTextAreaElement>(null);
  const measurement = useRef<HTMLDivElement>(null);
  const composing = useRef(false);
  const resize = useCallback(() => {
    const node = input.current;
    const measure = measurement.current;
    if (!node || !measure) return;
    const lineHeight = Number.parseFloat(getComputedStyle(node).lineHeight) || 24;
    const height = `${Math.min(Math.max(measure.scrollHeight, lineHeight * 2), lineHeight * 6)}px`;
    if (node.style.height !== height) node.style.height = height;
  }, [value]);
  useLayoutEffect(() => {
    resize();
    const node = input.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(resize);
    observer.observe(node);
    return () => observer.disconnect();
  }, [resize]);
  return (
    <form
      data-slot="prompt-input"
      className={cn(
        'agent-composer relative mx-3 mb-3 flex min-h-0 max-h-[55dvh] min-w-0 shrink-0 flex-col rounded-2xl border border-subtle bg-raised p-2.5 shadow-[var(--shadow-glass)] focus-within:border-strong',
        className,
      )}
      onSubmit={event => {
        event.preventDefault();
        if (canSend && !composing.current) onSubmit();
      }}
    >
      <div className="agent-composer-content min-h-0 overflow-y-auto">
        {context}
        <div className="relative">
          <div
            ref={measurement}
            aria-hidden
            className="pointer-events-none invisible absolute inset-x-0 top-0 whitespace-pre-wrap px-2 pt-1.5 text-sm leading-6 [overflow-wrap:anywhere]"
          >{`${value}\u200b`}</div>
          <textarea
            {...props}
            ref={node => {
              input.current = node;
              if (typeof textareaRef === 'function') textareaRef(node);
              else if (textareaRef) textareaRef.current = node;
            }}
            value={value}
            rows={2}
            className="box-border block w-full min-w-0 resize-none overflow-auto rounded-lg border-0 bg-transparent px-2 py-1.5 font-ui text-sm leading-6 text-foreground outline-none placeholder:text-subtle max-sm:text-base"
            onCompositionStart={event => {
              composing.current = true;
              props.onCompositionStart?.(event);
            }}
            onCompositionEnd={event => {
              composing.current = false;
              props.onCompositionEnd?.(event);
            }}
            onKeyDown={event => {
              onKeyDown?.(event);
              if (
                !submitOnEnter ||
                event.defaultPrevented ||
                event.key !== 'Enter' ||
                event.shiftKey ||
                event.nativeEvent.isComposing ||
                composing.current ||
                !window.matchMedia('(pointer: fine)').matches
              )
                return;
              event.preventDefault();
              if (canSend) onSubmit();
            }}
          />
        </div>
      </div>
      <div className="agent-composer-tools mt-2 grid min-w-0 shrink-0 items-center gap-1">
        {actions}
        <div className="agent-composer-model w-full min-w-0">{modelControl}</div>
        {onStop ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-[40px] p-[8px] pointer-coarse:size-[44px]"
            aria-label="停止运行"
            onClick={onStop}
          >
            <StopIcon size={18} />
          </Button>
        ) : (
          <Button
            type="submit"
            variant="primary"
            size="icon"
            aria-label={sending ? '提交中…' : '发送'}
            disabled={!canSend}
            className="size-[40px] shrink-0 rounded-full p-[8px] pointer-coarse:size-[44px]"
          >
            <ArrowUpIcon size={17} />
          </Button>
        )}
      </div>
      {note}
    </form>
  );
}
