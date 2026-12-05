import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { ArrowDownToLine, Check, Copy, CornerDownLeft, FilePlus2, Replace } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { AgentInsertMode } from '../../editor/selection/ask-agent-context';
import { MessageAction } from '../cuelark/message';

export function CopyButton({
  text,
  label,
  compact = false,
}: {
  text: string;
  label: string;
  compact?: boolean | undefined;
}) {
  const [state, setState] = useState<'idle' | 'copied' | 'error'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );
  return (
    <>
      <MessageAction
        label={label}
        className={compact ? 'size-6' : undefined}
        onClick={() => {
          if (timer.current !== null) {
            clearTimeout(timer.current);
            timer.current = null;
          }
          if (!navigator.clipboard) {
            setState('error');
            return;
          }
          void navigator.clipboard
            .writeText(text)
            .then(() => {
              setState('copied');
              timer.current = setTimeout(() => {
                setState('idle');
                timer.current = null;
              }, 2000);
            })
            .catch(() => setState('error'));
        }}
      >
        {state === 'copied' ? (
          <Check aria-hidden className="text-kb-success motion-safe:animate-[kb-check-pop_180ms_var(--kb-ease-out)]" />
        ) : (
          <Copy aria-hidden />
        )}
      </MessageAction>
      <span
        role="status"
        className={cn(
          'text-xs',
          state === 'copied'
            ? 'text-kb-success motion-safe:animate-[kb-content-enter_140ms_var(--kb-ease-out)]'
            : 'text-kb-danger',
        )}
      >
        {state === 'copied' ? '已复制' : state === 'error' ? '复制失败，请重试' : ''}
      </span>
    </>
  );
}
type ReflowFeedback = 'cursor' | 'append' | 'replace' | 'create_page';

export function AnswerReflowActions({
  markdown,
  canReplaceSelection,
  onInsertToDocument,
  onCreatePageFromAnswer,
}: {
  markdown: string;
  canReplaceSelection: boolean;
  onInsertToDocument?: ((markdown: string, mode: AgentInsertMode) => void | Promise<void>) | undefined;
  onCreatePageFromAnswer?: ((markdown: string) => void | Promise<void>) | undefined;
}) {
  const [feedback, setFeedback] = useState<ReflowFeedback | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<ReflowFeedback | null>(null);
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      mounted.current = false;
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  const clearTimer = () => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  };

  const showFeedback = (kind: ReflowFeedback) => {
    if (!mounted.current) return;
    clearTimer();
    setError(null);
    setFeedback(kind);
    timer.current = setTimeout(() => {
      if (mounted.current) setFeedback(null);
      timer.current = null;
    }, 2000);
  };

  const showError = (err: unknown) => {
    if (!mounted.current) return;
    clearTimer();
    setFeedback(null);
    setError(err instanceof Error && err.message.trim() ? err.message : '操作未能完成，请重试。');
  };

  const runAction = (kind: ReflowFeedback, fn: () => void | Promise<void>) => {
    if (inFlight.current) return;
    setError(null);
    try {
      const result = fn();
      if (result && typeof (result as Promise<unknown>).then === 'function') {
        inFlight.current = true;
        setPendingAction(kind);
        void (result as Promise<unknown>)
          .then(
            () => showFeedback(kind),
            err => showError(err),
          )
          .finally(() => {
            inFlight.current = false;
            if (mounted.current) setPendingAction(null);
          });
      } else {
        showFeedback(kind);
      }
    } catch (err) {
      showError(err);
    }
  };

  const statusText = feedback === null ? '' : feedback === 'create_page' ? '已存为新页' : '已插入';
  const actionsDisabled = pendingAction !== null;

  return (
    <>
      {onInsertToDocument && (
        <>
          <Button
            size="sm"
            variant="ghost"
            aria-label="插入光标"
            disabled={actionsDisabled}
            busy={pendingAction === 'cursor'}
            onClick={() => runAction('cursor', () => onInsertToDocument(markdown, 'cursor'))}
          >
            {feedback === 'cursor' ? <Check aria-hidden className="text-kb-primary" /> : <CornerDownLeft aria-hidden />}
            插入光标
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label="追加文末"
            disabled={actionsDisabled}
            busy={pendingAction === 'append'}
            onClick={() => runAction('append', () => onInsertToDocument(markdown, 'append'))}
          >
            {feedback === 'append' ? (
              <Check aria-hidden className="text-kb-primary" />
            ) : (
              <ArrowDownToLine aria-hidden />
            )}
            追加文末
          </Button>
          {canReplaceSelection && (
            <Button
              size="sm"
              variant="ghost"
              aria-label="替换选区"
              disabled={actionsDisabled}
              busy={pendingAction === 'replace'}
              className="text-kb-accent-fg hover:bg-kb-accent-soft hover:text-kb-accent-fg"
              onClick={() => runAction('replace', () => onInsertToDocument(markdown, 'replace'))}
            >
              {feedback === 'replace' ? <Check aria-hidden className="text-kb-success" /> : <Replace aria-hidden />}
              替换选区
            </Button>
          )}
        </>
      )}
      {onCreatePageFromAnswer && (
        <Button
          size="sm"
          variant="ghost"
          aria-label="存为新页"
          disabled={actionsDisabled}
          busy={pendingAction === 'create_page'}
          onClick={() => runAction('create_page', () => onCreatePageFromAnswer(markdown))}
        >
          {feedback === 'create_page' ? <Check aria-hidden className="text-kb-primary" /> : <FilePlus2 aria-hidden />}
          存为新页
        </Button>
      )}
      <span role="status" className="text-xs text-kb-fg-muted">
        {statusText}
      </span>
      {error && (
        <span role="alert" className="text-xs text-kb-danger">
          {error}
        </span>
      )}
    </>
  );
}
