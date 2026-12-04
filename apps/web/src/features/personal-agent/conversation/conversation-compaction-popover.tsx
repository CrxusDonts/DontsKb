import type { BackendComponents } from '@dontskb/api-client';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Minimize2 } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { notify } from '../../../ui/notifications';
import { Button } from '../cuelark/button';
import { Input } from '../cuelark/input';
import { Popover, PopoverContent, PopoverTrigger } from '../cuelark/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '../cuelark/tooltip';
import type { ConversationMessage, PersonalTask } from '../runtime/task-stream';

const ACTIVE_TASK_STATUSES = new Set(['queued', 'running', 'stopping', 'waiting_confirmation']);
const TERMINAL_TASK_STATUSES = new Set(['completed', 'blocked', 'cancelled']);
const MAX_INSTRUCTION_LENGTH = 500;

export interface ConversationCompactionState {
  disabled: boolean;
  reason: string | null;
}

function taskTimestamp(task: PersonalTask): number {
  const updated = task.updatedAt ? Date.parse(task.updatedAt) : Number.NaN;
  if (Number.isFinite(updated)) return updated;
  const created = task.createdAt ? Date.parse(task.createdAt) : Number.NaN;
  return Number.isFinite(created) ? created : Number.NaN;
}

export function getConversationCompactionState({
  tasks,
  messages,
  hasSnapshot,
  compacting,
}: {
  tasks: readonly PersonalTask[];
  messages: readonly ConversationMessage[];
  hasSnapshot: boolean;
  compacting: boolean;
}): ConversationCompactionState {
  if (!hasSnapshot) {
    return { disabled: true, reason: '正在读取会话记录' };
  }
  if (compacting) {
    return { disabled: true, reason: '正在压缩上下文…' };
  }
  const hasActiveTask = tasks.some(task => !task.queueDisposition && ACTIVE_TASK_STATUSES.has(task.status));
  if (hasActiveTask) {
    return { disabled: true, reason: '当前有任务运行、排队或等待确认，完成后可压缩上下文' };
  }
  const terminalTasks = tasks.filter(task => !task.queueDisposition && TERMINAL_TASK_STATUSES.has(task.status));
  const hasForkHistory = messages.some(message => message.kind === 'fork_history');
  const compactionMessages = messages.filter(message => message.kind === 'compaction_summary');
  if (compactionMessages.length === 0) {
    if (terminalTasks.length === 0 && !hasForkHistory) {
      return { disabled: true, reason: '当前暂无可压缩的对话历史' };
    }
    return { disabled: false, reason: null };
  }
  let latestCompactionTime = -Infinity;
  for (const message of compactionMessages) {
    const parsed = Date.parse(message.createdAt);
    if (Number.isFinite(parsed) && parsed > latestCompactionTime) {
      latestCompactionTime = parsed;
    }
  }
  const hasNewTerminalTask = terminalTasks.some(task => {
    const parsed = taskTimestamp(task);
    return Number.isFinite(parsed) && Number.isFinite(latestCompactionTime) && parsed > latestCompactionTime;
  });
  if (!hasNewTerminalTask) {
    return { disabled: true, reason: '距上次压缩后暂无新的已完成对话' };
  }
  return { disabled: false, reason: null };
}

export interface ConversationCompactionPopoverProps {
  tasks: readonly PersonalTask[];
  messages: readonly ConversationMessage[];
  hasSnapshot: boolean;
  compacting: boolean;
  onCompact?:
    | ((instruction?: string | null) => Promise<BackendComponents['schemas']['AgentConversationCompaction']>)
    | undefined;
  buttonSize?: 'icon' | 'icon-sm';
}

export function ConversationCompactionPopover({
  tasks,
  messages,
  hasSnapshot,
  compacting,
  onCompact,
  buttonSize = 'icon',
}: ConversationCompactionPopoverProps) {
  const [open, setOpen] = useState(false);
  const [instruction, setInstruction] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const submittingRef = useRef(false);
  const composingRef = useRef(false);
  const mountedRef = useRef(true);
  const inputId = useId();
  const feedbackId = useId();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const busy = submitting || compacting;
  const state = getConversationCompactionState({ tasks, messages, hasSnapshot, compacting: busy });
  const disabledReason = !onCompact ? '当前暂不支持压缩上下文' : state.reason;
  const triggerDisabled = !open && (state.disabled || !onCompact);
  const trimmed = instruction.trim();
  const instructionLength = [...trimmed].length;
  const tooLong = instructionLength > MAX_INSTRUCTION_LENGTH;
  const canSubmit = !busy && !tooLong && !state.disabled && Boolean(onCompact);

  async function submit() {
    if (!canSubmit || submittingRef.current || composingRef.current || !onCompact) return;
    submittingRef.current = true;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const result = await onCompact(trimmed || null);
      if (!mountedRef.current) return;
      setOpen(false);
      setInstruction('');
      setSubmitError(null);
      notify({
        topic: 'agent-conversation-compaction',
        message:
          result && typeof result.compactedTurns === 'number' && result.compactedTurns > 0
            ? `已压缩较早上下文（涵盖 ${result.compactedTurns} 轮）`
            : '已压缩较早上下文',
        tone: 'success',
      });
    } catch (error) {
      if (!mountedRef.current) return;
      setSubmitError(error instanceof Error && error.message ? error.message : '压缩上下文失败，请稍后重试。');
    } finally {
      submittingRef.current = false;
      if (mountedRef.current) setSubmitting(false);
    }
  }

  if (triggerDisabled) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex" data-slot="compaction-disabled-trigger">
            <Button
              size={buttonSize}
              variant="ghost"
              aria-label="压缩上下文"
              aria-description={disabledReason ?? undefined}
              disabled
            >
              <Minimize2 aria-hidden />
            </Button>
          </span>
        </TooltipTrigger>
        <TooltipContent side="bottom">{disabledReason ?? '当前暂无可压缩的对话历史'}</TooltipContent>
      </Tooltip>
    );
  }

  return (
    <Popover
      open={open}
      onOpenChange={next => {
        if (submittingRef.current || compacting) return;
        if (next) {
          setSubmitError(null);
        }
        setOpen(next);
      }}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button size={buttonSize} variant="ghost" aria-label="压缩上下文" aria-expanded={open}>
              <Minimize2 aria-hidden />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom">压缩上下文</TooltipContent>
      </Tooltip>
      <PopoverContent
        align="end"
        className="w-80 p-3.5 text-xs"
        onEscapeKeyDown={event => {
          if (submittingRef.current || compacting || composingRef.current || isImeComposing(event)) {
            event.preventDefault();
          }
        }}
        onPointerDownOutside={event => {
          if (submittingRef.current || compacting) event.preventDefault();
        }}
        onInteractOutside={event => {
          if (submittingRef.current || compacting) event.preventDefault();
        }}
      >
        <form
          className="grid gap-3"
          onSubmit={event => {
            event.preventDefault();
            void submit();
          }}
        >
          <div className="space-y-1">
            <h3 className="m-0 text-[13px] font-semibold text-kb-fg">压缩较早对话上下文</h3>
            <p className="m-0 leading-5 text-kb-fg-muted">
              将当前会话较早历史浓缩为交接摘要供后续任务使用，原对话记录仍保留可查。
            </p>
          </div>
          <div className="grid gap-1.5">
            <label htmlFor={inputId} className="text-xs font-medium text-kb-fg">
              保留重点（可选）
            </label>
            <Input
              id={inputId}
              size="sm"
              value={instruction}
              readOnly={busy}
              placeholder="保留重点（可选），例如：保留接口与架构决策"
              aria-invalid={tooLong || undefined}
              aria-describedby={tooLong || submitError ? feedbackId : undefined}
              onCompositionStart={() => {
                composingRef.current = true;
              }}
              onCompositionEnd={() => {
                composingRef.current = false;
              }}
              onKeyDown={event => {
                if (
                  (composingRef.current || isImeComposing(event)) &&
                  (event.key === 'Enter' || event.key === 'Escape')
                ) {
                  event.preventDefault();
                  event.stopPropagation();
                }
              }}
              onChange={event => {
                setInstruction(event.target.value);
                setSubmitError(null);
              }}
            />
            {(tooLong || submitError) && (
              <p id={feedbackId} role="alert" className="m-0 text-xs text-kb-danger">
                {tooLong ? `保留重点最多 ${MAX_INSTRUCTION_LENGTH} 字。` : submitError}
              </p>
            )}
            {!tooLong && !submitError && !busy && state.disabled && state.reason && (
              <p role="status" className="m-0 text-xs text-kb-fg-muted">
                {state.reason}
              </p>
            )}
          </div>
          <div className="flex items-center justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
              取消
            </Button>
            <Button
              type="submit"
              size="sm"
              variant="primary"
              loading={busy}
              aria-label={busy ? '正在压缩…' : '开始压缩'}
              disabled={!canSubmit}
            >
              开始压缩
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
