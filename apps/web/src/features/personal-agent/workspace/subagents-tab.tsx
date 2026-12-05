import { cn } from '@dontskb/ui/kit/cn';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { Check, ChevronRight, Copy, GitFork } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { InlineNotice } from '../../../ui/inline-notice';
import { Badge } from '../cuelark/badge';
import { Button } from '../cuelark/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../cuelark/collapsible';
import {
  type AgentDelegatedTask,
  type AgentDelegatedTaskMaterial,
  buildFollowUpDelegatedPrompt,
  delegatedErrorShortLabel,
  formatDelegatedDuration,
  resolveDelegatedDisplayTitle,
  useLiveElapsedMs,
} from '../messages/delegated-task-meta';
import { InterimMarkdown } from '../messages/message-history';
import type { PersonalAgentApi } from '../personal-agent-api';
import { SubagentDiagnosticBanner, SubagentMaterialsSection, SubagentTraceList } from './subagent-trace-sections';
import { useDelegatedTaskDetail } from './use-delegated-task-detail';

export { useDelegatedTaskDetail } from './use-delegated-task-detail';

export interface SubagentInspectorProps {
  taskId: string;
  task: AgentDelegatedTask;
  compact?: boolean | undefined;
  enabled?: boolean | undefined;
  readDetail?: PersonalAgentApi['delegatedTaskDetail'] | undefined;
  onCancelDelegatedTask?: ((taskId: string, childId: string) => Promise<unknown>) | undefined;
  onPrefillPrompt?: ((prompt: string, mode: 'retry' | 'adjust' | 'followup') => void) | undefined;
  onOpenMaterial?: ((material: AgentDelegatedTaskMaterial) => void) | undefined;
}

export function SubagentInspector({
  taskId,
  task,
  compact = false,
  enabled = true,
  readDetail,
  onCancelDelegatedTask,
  onPrefillPrompt,
  onOpenMaterial,
}: SubagentInspectorProps) {
  const { detail, loading, error, incrementalError, retry } = useDelegatedTaskDetail({
    taskId,
    summary: task,
    readDetail,
    enabled,
  });

  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState(false);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle');
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [traceOverride, setTraceOverride] = useState<{ childId: string; open: boolean } | null>(null);

  useEffect(
    () => () => {
      if (copyTimer.current !== null) clearTimeout(copyTimer.current);
    },
    [],
  );

  useEffect(() => {
    setCancelError(false);
    setCopyState('idle');
  }, [taskId, task.id]);

  const effectiveTask: AgentDelegatedTask = detail
    ? {
        ...detail.task,
        ...task,
        startedAt: task.startedAt ?? detail.task.startedAt ?? null,
        finishedAt: task.finishedAt ?? detail.task.finishedAt ?? null,
        durationMs: task.durationMs ?? detail.task.durationMs ?? null,
        errorCode: task.errorCode ?? detail.task.errorCode ?? null,
        errorMessage: task.errorMessage ?? detail.task.errorMessage ?? null,
        summary: task.summary ?? detail.task.summary ?? null,
        fullResultChars: task.fullResultChars ?? detail.task.fullResultChars ?? null,
      }
    : task;

  const running = effectiveTask.status === 'running';
  const failed = effectiveTask.status === 'failed';
  const cancelled = effectiveTask.status === 'cancelled';
  const succeeded = effectiveTask.status === 'succeeded';

  const displayTitle = resolveDelegatedDisplayTitle(effectiveTask);
  const elapsedMs = useLiveElapsedMs(running, effectiveTask.startedAt, effectiveTask.durationMs);
  const durationLabel = formatDelegatedDuration(elapsedMs, { live: running && Boolean(effectiveTask.startedAt) });

  const steps = detail?.steps ?? [];
  const materials = detail?.materials ?? [];
  const contextText = detail?.context?.trim() ?? '';
  const outputText = (detail?.fullOutput ?? effectiveTask.summary ?? '').trim();
  const outputChars = effectiveTask.fullResultChars ?? (outputText ? outputText.length : null);

  const defaultTraceOpen = !(succeeded && Boolean(outputText));
  const traceOpen = traceOverride?.childId === effectiveTask.id ? traceOverride.open : defaultTraceOpen;

  const iterationText =
    typeof effectiveTask.iterationCount === 'number' &&
    (effectiveTask.iterationCount > 0 || (running && effectiveTask.maxIterations))
      ? `${effectiveTask.iterationCount}${effectiveTask.maxIterations ? `/${effectiveTask.maxIterations}` : ''} 轮`
      : null;
  const toolCallsText =
    typeof effectiveTask.toolCallCount === 'number' && effectiveTask.toolCallCount > 0
      ? `${effectiveTask.toolCallCount} 次工具调用`
      : null;

  const metaParts = [
    running
      ? '运行中'
      : succeeded
        ? '已完成'
        : cancelled
          ? '已取消'
          : `${delegatedErrorShortLabel(effectiveTask.errorCode)}失败`,
    iterationText,
    durationLabel ? (running ? `已用 ${durationLabel}` : durationLabel) : null,
    succeeded && outputChars ? `${outputChars.toLocaleString('zh-CN')} 字` : toolCallsText,
  ].filter(Boolean);

  async function handleCancel() {
    if (!onCancelDelegatedTask || cancelling) return;
    setCancelling(true);
    setCancelError(false);
    try {
      await onCancelDelegatedTask(taskId, effectiveTask.id);
    } catch {
      setCancelError(true);
    } finally {
      setCancelling(false);
    }
  }

  function handleCopy() {
    if (!outputText) return;
    if (copyTimer.current !== null) {
      clearTimeout(copyTimer.current);
      copyTimer.current = null;
    }
    if (!navigator.clipboard) {
      setCopyState('error');
      return;
    }
    void navigator.clipboard
      .writeText(outputText)
      .then(() => {
        setCopyState('copied');
        copyTimer.current = setTimeout(() => {
          setCopyState('idle');
          copyTimer.current = null;
        }, 2000);
      })
      .catch(() => setCopyState('error'));
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-transparent">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-x-hidden overflow-y-auto px-4 py-4">
        {/* Primary Heading (role) + Local Controls + Meta */}
        <div className="flex min-w-0 items-start justify-between gap-2">
          <div className="grid min-w-0 flex-1 grid-cols-1 gap-1.5">
            {!compact && (
              <h3 className="m-0 min-w-0 break-words [overflow-wrap:anywhere] text-[15px] font-semibold leading-snug text-kb-ink">
                {displayTitle}
              </h3>
            )}
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              {failed ? (
                <Badge variant="destructive" size="md" className="max-w-full whitespace-normal text-left tabular-nums">
                  {metaParts.join(' · ')}
                </Badge>
              ) : cancelled ? (
                <Badge variant="neutral" size="md" className="max-w-full whitespace-normal text-left tabular-nums">
                  {metaParts.join(' · ')}
                </Badge>
              ) : (
                <span className="inline-flex min-w-0 flex-wrap items-center gap-1.5 text-xs tabular-nums text-kb-fg-muted">
                  {succeeded && <Check aria-hidden className="size-3.5 shrink-0 text-kb-success" />}
                  <span className="min-w-0 break-words">{metaParts.join(' · ')}</span>
                </span>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {running && onCancelDelegatedTask && (
              <Button
                size="sm"
                variant="outline"
                loading={cancelling}
                className="pointer-coarse:min-h-11"
                onClick={() => void handleCancel()}
              >
                停止此子任务
              </Button>
            )}
            {succeeded && outputText && (
              <Button
                size="sm"
                variant="ghost"
                className="text-xs text-kb-fg-muted hover:text-kb-fg pointer-coarse:min-h-11"
                onClick={handleCopy}
              >
                {copyState === 'copied' ? <Check aria-hidden className="text-kb-success" /> : <Copy aria-hidden />}
                {copyState === 'copied' ? '已复制' : '复制全文'}
              </Button>
            )}
          </div>
        </div>

        {cancelError && <InlineNotice tone="error">停止请求尚未确认，请稍后重试。</InlineNotice>}

        {/* Full Delegated Goal (Secondary Block) */}
        <div className="min-w-0 rounded-kb-tile bg-kb-well/55 px-3.5 py-2.5">
          <div className="mb-1 text-[11px] font-medium text-kb-ink-2">委派指令</div>
          <p className="m-0 min-w-0 whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-[13px] leading-relaxed text-kb-ink-2">
            {effectiveTask.goal}
          </p>
        </div>

        {/* Collapsible Context */}
        {contextText && (
          <Collapsible defaultOpen={false} className="min-w-0">
            <CollapsibleTrigger className="group/ctx flex min-h-9 w-full min-w-0 cursor-pointer items-center gap-2 rounded-full border-0 bg-kb-well/65 px-3.5 py-2 text-left text-xs text-kb-ink-2 transition-colors hover:bg-kb-well focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-amber pointer-coarse:min-h-11">
              <ChevronRight
                aria-hidden
                className="size-3.5 shrink-0 transition-transform duration-150 group-data-[state=open]/ctx:rotate-90"
              />
              <span className="min-w-0 truncate">
                传入背景（context · {contextText.length.toLocaleString('zh-CN')} 字）
              </span>
            </CollapsibleTrigger>
            <CollapsibleContent className="min-w-0">
              <div className="kb-reading-sheet mt-1.5 max-h-60 min-w-0 overflow-y-auto rounded-kb-tile px-4 py-3 text-xs leading-6 whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-kb-ink-2">
                {contextText}
              </div>
            </CollapsibleContent>
          </Collapsible>
        )}

        {/* Failure / Cancelled Warm Diagnostic Banner */}
        {(failed || cancelled) && (
          <SubagentDiagnosticBanner
            task={effectiveTask}
            detail={detail}
            failed={failed}
            cancelled={cancelled}
            materialsCount={materials.length}
            onPrefillPrompt={onPrefillPrompt}
          />
        )}

        {/* Loading / Fetch Error */}
        {loading && !detail && (
          <div role="status" aria-label="正在加载子任务详情" className="grid min-w-0 grid-cols-1 gap-2.5 py-2">
            <Skeleton className="h-9 w-full rounded-full bg-kb-well" />
            <Skeleton className="h-14 w-full rounded-kb-tile bg-kb-well" />
            <Skeleton className="h-14 w-5/6 rounded-kb-tile bg-kb-well" />
            <span className="sr-only">正在加载子任务详情…</span>
          </div>
        )}

        {error && !detail && (
          <InlineNotice
            tone="error"
            action={
              <Button size="sm" variant="ghost" onClick={retry}>
                重试
              </Button>
            }
          >
            无法读取子任务详情与执行轨迹。
          </InlineNotice>
        )}

        {incrementalError && detail && (
          <InlineNotice
            tone="info"
            action={
              <Button size="sm" variant="ghost" onClick={retry}>
                重新同步
              </Button>
            }
          >
            最新轨迹步骤尚未同步，请重试。
          </InlineNotice>
        )}

        {/* Execution Trace Section */}
        {detail &&
          (succeeded && outputText ? (
            <Collapsible
              open={traceOpen}
              onOpenChange={open => setTraceOverride({ childId: effectiveTask.id, open })}
              className="min-w-0"
            >
              <CollapsibleTrigger className="group/trace flex min-h-9 w-full min-w-0 cursor-pointer items-center gap-2 rounded-full border-0 bg-kb-well/65 px-3.5 py-2 text-left text-xs text-kb-ink-2 transition-colors hover:bg-kb-well focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-amber pointer-coarse:min-h-11">
                <ChevronRight
                  aria-hidden
                  className="size-3.5 shrink-0 transition-transform duration-150 group-data-[state=open]/trace:rotate-90"
                />
                <span className="min-w-0 truncate">查看执行轨迹（{steps.length} 步）</span>
              </CollapsibleTrigger>
              <CollapsibleContent className="min-w-0 pt-2.5">
                <SubagentTraceList steps={steps} materials={materials} onOpenMaterial={onOpenMaterial} />
              </CollapsibleContent>
            </Collapsible>
          ) : (
            <section aria-label="执行轨迹" className="grid min-w-0 grid-cols-1 gap-2">
              <div className="flex min-w-0 items-center justify-between gap-2">
                <h4 className="m-0 text-xs font-medium text-kb-fg-muted">执行轨迹</h4>
                {steps.length > 0 && (
                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-kb-fg-faint">
                    {steps.length} 个步骤
                  </span>
                )}
              </div>
              <SubagentTraceList steps={steps} materials={materials} onOpenMaterial={onOpenMaterial} />
            </section>
          ))}

        {/* Full Un-truncated Markdown Output */}
        {outputText && (
          <section aria-label="子任务产出" className="grid min-w-0 grid-cols-1 gap-2.5">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="kb-tabular inline-flex max-w-full items-center rounded-full bg-kb-well px-2.5 py-0.5 text-[11px] text-kb-ink-2">
                完整正文{outputChars ? `（${outputChars.toLocaleString('zh-CN')} 字）` : ''}
                {effectiveTask.truncated ? ' · 摘要已回传主对话' : ''}
              </span>
              {copyState === 'error' && (
                <span role="alert" className="text-xs text-kb-danger">
                  复制失败，请手动选中复制
                </span>
              )}
            </div>

            {detail?.outputTruncated && (
              <InlineNotice tone="info">
                产出超过详情单次展示上限（64KiB），已展示完整前段
                {detail.fullResultRef ? `（引用 ${detail.fullResultRef}）` : ''}。
              </InlineNotice>
            )}

            <div className="kb-reading-sheet min-w-0 overflow-hidden rounded-kb-hero-panel p-4">
              <InterimMarkdown text={outputText} className="max-w-none text-[14px] leading-[1.78] text-kb-ink" />
            </div>
          </section>
        )}

        {/* Frozen Materials Section */}
        <SubagentMaterialsSection
          materials={materials}
          failedOrCancelled={failed || cancelled}
          onOpenMaterial={onOpenMaterial}
        />
      </div>

      {/* Sticky Footer Action Bar for Completed Tasks */}
      {succeeded && outputText && (onPrefillPrompt || outputText) && (
        <div className="flex shrink-0 items-center gap-2 border-t-[0.5px] border-kb-hairline bg-transparent px-4 py-2.5">
          {onPrefillPrompt && (
            <Button
              size="sm"
              variant="primary"
              className={cn('pointer-coarse:min-h-11', compact && 'flex-1')}
              onClick={() => onPrefillPrompt(buildFollowUpDelegatedPrompt(effectiveTask), 'followup')}
            >
              基于此结果追问
            </Button>
          )}
          <Button size="sm" variant="outline" className="pointer-coarse:min-h-11" onClick={handleCopy}>
            {copyState === 'copied' ? '已复制' : '复制 Markdown'}
          </Button>
          <span role="status" className="sr-only">
            {copyState === 'copied' ? '已复制 Markdown 正文' : ''}
          </span>
        </div>
      )}
    </div>
  );
}

export function SubagentsTab({
  taskId,
  selectedSubagent,
  compact = false,
  readDetail,
  onCancelDelegatedTask,
  onPrefillPrompt,
  onOpenMaterial,
}: {
  taskId: string;
  selectedSubagent: AgentDelegatedTask | null;
  compact?: boolean | undefined;
  readDetail?: PersonalAgentApi['delegatedTaskDetail'] | undefined;
  onCancelDelegatedTask?: ((taskId: string, childId: string) => Promise<unknown>) | undefined;
  onPrefillPrompt?: ((prompt: string, mode: 'retry' | 'adjust' | 'followup') => void) | undefined;
  onOpenMaterial?: ((material: AgentDelegatedTaskMaterial) => void) | undefined;
}) {
  if (!selectedSubagent) {
    return (
      <div className="flex flex-1 items-center justify-center bg-transparent p-6">
        <div className="kb-reading-sheet max-w-72 rounded-kb-panel p-6 text-center">
          <GitFork aria-hidden className="mx-auto mb-2.5 size-6 text-kb-ink-3" />
          <h3 className="m-0 text-[13.5px] font-semibold text-kb-ink">暂无子任务记录</h3>
          <p className="m-0 mt-1.5 text-xs leading-5 text-kb-ink-2">
            当主任务并行委派子任务调研或审阅时，点击卡片可在此查看轨迹与全文。
          </p>
        </div>
      </div>
    );
  }

  return (
    <SubagentInspector
      taskId={taskId}
      task={selectedSubagent}
      compact={compact}
      enabled
      readDetail={readDetail}
      onCancelDelegatedTask={onCancelDelegatedTask}
      onPrefillPrompt={onPrefillPrompt}
      onOpenMaterial={onOpenMaterial}
    />
  );
}
