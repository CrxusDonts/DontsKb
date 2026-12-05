import { cn } from '@dontskb/ui/kit/cn';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { AlertCircle, ArrowUpRight, Ban, Check, ChevronRight, Clock, Copy, FileText, GitFork } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { InlineNotice } from '../../../ui/inline-notice';
import { Badge } from '../cuelark/badge';
import { Button } from '../cuelark/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../cuelark/collapsible';
import { Reasoning } from '../cuelark/reasoning';
import { Tool, type ToolStatus } from '../cuelark/tool';
import {
  type AgentDelegatedTask,
  type AgentDelegatedTaskDetail,
  type AgentDelegatedTaskMaterial,
  type AgentDelegatedTaskStep,
  buildAdjustDelegatedPrompt,
  buildFollowUpDelegatedPrompt,
  buildRetryDelegatedPrompt,
  computeAfterStep,
  delegatedErrorBannerTitle,
  delegatedErrorShortLabel,
  formatDelegatedDuration,
  mergeDelegatedSteps,
  resolveDelegatedDisplayTitle,
  useLiveElapsedMs,
} from '../messages/delegated-task-meta';
import { InterimMarkdown } from '../messages/message-history';
import type { PersonalAgentApi } from '../personal-agent-api';

interface DelegatedDetailState {
  key: string;
  detail: AgentDelegatedTaskDetail | null;
  loadedTraceVersion: number | null;
  loadedStatus: AgentDelegatedTask['status'] | null;
  error: boolean;
  incrementalError: boolean;
}

function mergeDelegatedMaterials(
  existing: AgentDelegatedTaskMaterial[],
  incoming: AgentDelegatedTaskMaterial[],
): AgentDelegatedTaskMaterial[] {
  if (!incoming.length) return existing;
  const byId = new Map<string, AgentDelegatedTaskMaterial>();
  for (const item of existing) byId.set(item.id, item);
  for (const item of incoming) byId.set(item.id, item);
  return [...byId.values()];
}

function parseStepInput(raw?: string | null): unknown {
  if (!raw?.trim()) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

export function useDelegatedTaskDetail({
  taskId,
  summary,
  readDetail,
  enabled = true,
}: {
  taskId: string;
  summary: AgentDelegatedTask | null;
  readDetail?: PersonalAgentApi['delegatedTaskDetail'] | undefined;
  enabled?: boolean | undefined;
}) {
  const childId = summary?.id ?? '';
  const targetKey = enabled && summary ? `${taskId}:${childId}` : '';
  const traceVersion = summary?.traceVersion ?? 0;
  const status = summary?.status ?? null;

  const [state, setState] = useState<DelegatedDetailState>({
    key: '',
    detail: null,
    loadedTraceVersion: null,
    loadedStatus: null,
    error: false,
    incrementalError: false,
  });
  const [loading, setLoading] = useState(false);
  const [retrySeq, setRetrySeq] = useState(0);

  const stateRef = useRef(state);
  const handledRetryRef = useRef(0);

  useEffect(() => {
    if (!enabled || !summary || !readDetail || !targetKey) {
      setLoading(false);
      return;
    }

    if (stateRef.current.key !== targetKey) {
      const fresh: DelegatedDetailState = {
        key: targetKey,
        detail: null,
        loadedTraceVersion: null,
        loadedStatus: null,
        error: false,
        incrementalError: false,
      };
      stateRef.current = fresh;
      setState(fresh);
    }

    const current = stateRef.current;
    const isInitial = current.detail === null;
    const versionChanged = current.loadedTraceVersion !== null && traceVersion > current.loadedTraceVersion;
    const statusChanged = current.loadedStatus !== null && status !== current.loadedStatus;
    const isManualRetry = retrySeq > handledRetryRef.current;

    if (!isInitial && !versionChanged && !statusChanged && !isManualRetry) {
      return;
    }

    handledRetryRef.current = retrySeq;
    const computedAfterStep = isInitial ? 0 : computeAfterStep(current.detail?.steps ?? []);
    const afterStep = computedAfterStep > 0 ? computedAfterStep : undefined;

    const controller = new AbortController();
    if (isInitial) setLoading(true);

    void readDetail(taskId, childId, afterStep, controller.signal)
      .then(incoming => {
        if (controller.signal.aborted) return;
        const prev = stateRef.current.key === targetKey ? stateRef.current.detail : null;
        const mergedSteps = mergeDelegatedSteps(prev?.steps ?? [], incoming.steps ?? []);
        const mergedMaterials = mergeDelegatedMaterials(prev?.materials ?? [], incoming.materials ?? []);
        const mergedDetail: AgentDelegatedTaskDetail = {
          task: incoming.task,
          context: incoming.context ?? prev?.context ?? null,
          fullOutput: incoming.fullOutput ?? prev?.fullOutput ?? null,
          outputTruncated: incoming.outputTruncated ?? prev?.outputTruncated ?? false,
          fullResultRef: incoming.fullResultRef ?? prev?.fullResultRef ?? null,
          errorDiagnostic: incoming.errorDiagnostic ?? prev?.errorDiagnostic ?? null,
          steps: mergedSteps,
          materials: mergedMaterials,
        };
        const nextState: DelegatedDetailState = {
          key: targetKey,
          detail: mergedDetail,
          loadedTraceVersion: Math.max(traceVersion, incoming.task.traceVersion ?? 0),
          loadedStatus: incoming.task.status,
          error: false,
          incrementalError: false,
        };
        stateRef.current = nextState;
        setState(nextState);
        setLoading(false);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        const nextState: DelegatedDetailState = {
          ...stateRef.current,
          key: targetKey,
          error: isInitial,
          incrementalError: !isInitial,
        };
        stateRef.current = nextState;
        setState(nextState);
        setLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [enabled, taskId, childId, targetKey, traceVersion, status, readDetail, retrySeq]);

  const retry = useCallback(() => {
    setRetrySeq(value => value + 1);
  }, []);

  const scoped = state.key === targetKey ? state : null;
  return {
    detail: scoped?.detail ?? null,
    loading: Boolean(enabled && summary && readDetail && (loading || (scoped === null && targetKey !== ''))),
    error: Boolean(scoped?.error),
    incrementalError: Boolean(scoped?.incrementalError),
    retry,
  };
}

function mapToolStatus(status: AgentDelegatedTaskStep['status']): ToolStatus {
  if (status === 'running') return 'running';
  if (status === 'completed') return 'success';
  return 'error';
}

function SubagentTraceList({
  steps,
  materials,
  onOpenMaterial,
}: {
  steps: AgentDelegatedTaskStep[];
  materials: AgentDelegatedTaskMaterial[];
  onOpenMaterial?: ((material: AgentDelegatedTaskMaterial) => void) | undefined;
}) {
  if (!steps.length) {
    return (
      <p className="m-0 rounded-kb-tile border-[0.5px] border-dashed border-kb-hairline px-3.5 py-2.5 text-xs text-kb-ink-2">
        暂无已记录的执行步骤。
      </p>
    );
  }

  return (
    <div
      aria-label="执行轨迹步骤"
      className="ms-1.5 grid min-w-0 grid-cols-1 gap-2 border-s-[0.5px] border-dashed border-kb-hairline ps-3.5"
    >
      {steps.map(step => {
        const durationSeconds = step.durationMs != null ? step.durationMs / 1000 : undefined;

        if (step.kind === 'thinking') {
          return (
            <div
              key={step.id || `step-${step.stepNo}`}
              className="kb-reading-sheet min-w-0 overflow-hidden rounded-kb-tile px-3.5 py-2.5"
            >
              <Reasoning
                streaming={step.status === 'running'}
                {...(step.durationMs != null ? { duration: Math.max(1, Math.round(step.durationMs / 1000)) } : {})}
                label={step.title || '思考摘要'}
              >
                <p className="m-0 min-w-0 whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-xs leading-relaxed text-kb-fg-muted">
                  {step.detailSummary?.trim() || step.outputPreview?.trim() || step.title}
                </p>
              </Reasoning>
            </div>
          );
        }

        if (step.kind === 'error') {
          const detailText = step.detailSummary?.trim();
          const outputText = step.outputPreview?.trim();
          return (
            <Tool
              key={step.id || `step-${step.stepNo}`}
              name={step.title || '执行异常'}
              status="error"
              duration={durationSeconds}
              output={outputText || undefined}
              defaultOpen
            >
              {detailText && (
                <p className="m-0 min-w-0 break-words [overflow-wrap:anywhere] text-xs leading-relaxed text-kb-fg-muted">
                  {detailText}
                </p>
              )}
            </Tool>
          );
        }

        const matchedMaterial = step.materialId
          ? (materials.find(item => item.id === step.materialId) ?? {
              id: step.materialId,
              title: step.detailSummary?.trim() || '冻结材料',
              revision: 1,
            })
          : null;

        const toolLabel = step.detailSummary?.trim() ? `${step.title} · ${step.detailSummary.trim()}` : step.title;

        return (
          <Tool
            key={step.id || `step-${step.stepNo}`}
            name={toolLabel}
            description={step.detailSummary ?? undefined}
            status={mapToolStatus(step.status)}
            duration={durationSeconds}
            input={parseStepInput(step.inputJson)}
            output={step.outputPreview?.trim() ? step.outputPreview : undefined}
            defaultOpen={step.status === 'failed' || step.status === 'cancelled' || step.status === 'running'}
          >
            {matchedMaterial && onOpenMaterial && (
              <div className="flex items-center justify-end">
                <Button
                  size="xs"
                  variant="ghost"
                  className="pointer-coarse:min-h-11"
                  onClick={() => onOpenMaterial(matchedMaterial)}
                >
                  <FileText aria-hidden />
                  预览冻结材料
                  <ArrowUpRight aria-hidden />
                </Button>
              </div>
            )}
          </Tool>
        );
      })}
    </div>
  );
}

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

        {/* Collapsible Context (when present and not compact-folded with trace, or always clean) */}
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
          <section
            aria-label={failed ? '失败诊断' : '取消说明'}
            role={failed ? 'alert' : 'status'}
            className={cn(
              'min-w-0 rounded-kb-panel border-[0.5px] p-4',
              failed
                ? 'border-kb-danger/25 bg-kb-danger-tint/70 text-kb-ink'
                : 'border-kb-hairline bg-kb-well/75 text-kb-ink',
            )}
          >
            <div className="flex min-w-0 items-start gap-2">
              {failed ? (
                effectiveTask.errorCode === 'timeout' ? (
                  <Clock aria-hidden className="mt-0.5 size-4 shrink-0 text-kb-danger" />
                ) : (
                  <AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0 text-kb-danger" />
                )
              ) : (
                <Ban aria-hidden className="mt-0.5 size-4 shrink-0 text-kb-fg-muted" />
              )}
              <div className="min-w-0 flex-1">
                <h4
                  className={cn(
                    'm-0 break-words [overflow-wrap:anywhere] text-[13.5px] font-semibold',
                    failed ? 'text-kb-danger' : 'text-kb-fg',
                  )}
                >
                  {delegatedErrorBannerTitle(effectiveTask)}
                </h4>
                <p className="m-0 mt-1.5 break-words [overflow-wrap:anywhere] text-xs leading-6 text-kb-fg-muted">
                  {effectiveTask.errorMessage?.trim() ||
                    (cancelled
                      ? '已停止该子任务，其余并行子任务与主任务不受影响。'
                      : '子任务执行未完成，可检查下方步骤后重新委派。')}
                  {materials.length > 0 && ` 前期读取的 ${materials.length} 份材料已冻结保留，重跑可直接复用。`}
                </p>
              </div>
            </div>

            {onPrefillPrompt && (
              <div className="mt-3.5 flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  className="pointer-coarse:min-h-11"
                  onClick={() => onPrefillPrompt(buildRetryDelegatedPrompt(effectiveTask), 'retry')}
                >
                  带此目标重新委派
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="pointer-coarse:min-h-11"
                  onClick={() => onPrefillPrompt(buildAdjustDelegatedPrompt(effectiveTask), 'adjust')}
                >
                  调整要求后重跑
                </Button>
              </div>
            )}

            {(detail?.errorDiagnostic || effectiveTask.errorCode) && (
              <Collapsible
                defaultOpen={false}
                className={cn('mt-3 min-w-0 border-t pt-2.5', failed ? 'border-kb-danger/15' : 'border-kb-line/70')}
              >
                <CollapsibleTrigger
                  className={cn(
                    'group/diag flex min-h-7 w-full min-w-0 cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-left font-mono text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-kb-accent pointer-coarse:min-h-11',
                    failed ? 'text-kb-danger/85' : 'text-kb-fg-muted',
                  )}
                >
                  <ChevronRight
                    aria-hidden
                    className="size-3 shrink-0 transition-transform duration-150 group-data-[state=open]/diag:rotate-90"
                  />
                  <span className="min-w-0 truncate">
                    技术诊断
                    {effectiveTask.errorCode ? ` · errorCode: ${effectiveTask.errorCode}` : ''}
                  </span>
                </CollapsibleTrigger>
                <CollapsibleContent className="min-w-0">
                  <pre className="m-0 mt-2 max-h-40 min-w-0 max-w-full overflow-auto rounded-kb-tile border-[0.5px] border-kb-hairline bg-kb-reading-surface p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-all text-kb-ink-2">
                    {detail?.errorDiagnostic?.trim() || `errorCode=${effectiveTask.errorCode ?? 'unknown'}`}
                  </pre>
                </CollapsibleContent>
              </Collapsible>
            )}
          </section>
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
        {materials.length > 0 && (
          <section
            aria-label="已冻结材料"
            className="grid min-w-0 grid-cols-1 gap-2 border-t-[0.5px] border-kb-hairline pt-3.5"
          >
            <h4 className="m-0 text-xs font-medium text-kb-ink-2">
              {failed || cancelled ? '已保留的冻结材料' : '已冻结材料'}（{materials.length}）
            </h4>
            <div className="flex min-w-0 flex-wrap gap-2">
              {materials.map(material => (
                <button
                  key={material.id}
                  type="button"
                  onClick={() => onOpenMaterial?.(material)}
                  disabled={!onOpenMaterial}
                  className={cn(
                    'kb-glass-chrome inline-flex min-h-8 min-w-0 max-w-full items-center gap-1.5 rounded-full px-3 py-1.5 text-left text-xs text-kb-ink transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-amber pointer-coarse:min-h-11',
                    onOpenMaterial ? 'cursor-pointer hover:bg-kb-well/70' : 'cursor-default',
                  )}
                >
                  <FileText aria-hidden className="size-3.5 shrink-0 text-kb-ink-2" />
                  <span className="min-w-0 max-w-48 truncate font-medium">{material.title}</span>
                  <span className="kb-tabular shrink-0 font-mono text-[11px] text-kb-ink-3">r{material.revision}</span>
                  {onOpenMaterial && <ArrowUpRight aria-hidden className="size-3 shrink-0 text-kb-ink-3" />}
                </button>
              ))}
            </div>
            {onOpenMaterial && <p className="m-0 text-[11px] text-kb-ink-3">点击跳转至「文件」预览原文</p>}
          </section>
        )}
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
