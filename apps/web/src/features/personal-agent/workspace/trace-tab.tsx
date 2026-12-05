import { cn } from '@dontskb/ui/kit/cn';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { Activity, ArrowUpRight, FileCode2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { InlineNotice } from '../../../ui/inline-notice';
import { Button } from '../cuelark/button';
import { TraceWaterfall } from '../cuelark/trace-waterfall';
import type { AgentDelegatedTaskDetail } from '../messages/delegated-task-meta';
import {
  type ExecutionApi,
  type ExecutionItem,
  executionStatusLabels,
  formatExecutionDuration,
  isExecutionFailure,
} from '../messages/execution-item';
import { cleanPreview, extractWorkspaceFilePreview, formatRawJson } from '../messages/execution-semantics';
import { formatCompactDuration } from '../overview/overview-summary';
import type { PersonalAgentApi } from '../personal-agent-api';
import type { PersonalTask } from '../runtime/task-stream';
import { type AgentTraceSpan, buildTaskTraceSpans } from './trace-builder';

interface CachedExecutionPage {
  items: ExecutionItem[];
  nextCursor?: string | undefined;
  loaded: boolean;
}

export interface TraceTabProps {
  task: PersonalTask | null;
  active: boolean;
  scope?: string | undefined;
  executionApi?: ExecutionApi | undefined;
  readDelegatedTaskDetail?: PersonalAgentApi['delegatedTaskDetail'] | undefined;
  onSelectSubagent?: ((taskId: string, childId: string) => void) | undefined;
  onOpenWorkspaceFile?: ((taskId: string, filePath: string) => void) | undefined;
}

export function TraceTab({
  task,
  active,
  scope,
  executionApi,
  readDelegatedTaskDetail,
  onSelectSubagent,
  onOpenWorkspaceFile,
}: TraceTabProps) {
  const cacheKey = task ? `${scope ?? ''}:${task.id}:${task.goalRevision}` : '';
  const [cacheByKey, setCacheByKey] = useState<Record<string, CachedExecutionPage>>({});
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [fetchError, setFetchError] = useState(false);
  const [reloadSeq, setReloadSeq] = useState(0);

  const [delegatedDetails, setDelegatedDetails] = useState<Record<string, AgentDelegatedTaskDetail>>({});
  const [loadingChildIds, setLoadingChildIds] = useState<ReadonlySet<string>>(() => new Set());
  const childControllersRef = useRef<Map<string, AbortController>>(new Map());

  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [itemDetails, setItemDetails] = useState<
    Record<string, { loading: boolean; error: boolean; input?: string | undefined; output?: string | undefined }>
  >({});

  // Reset per-task selection when switching task
  useEffect(() => {
    setSelectedItemId(null);
    setFetchError(false);
  }, [cacheKey]);

  // Abort any in-flight subagent detail fetches on unmount or scope/task switch
  useEffect(() => {
    return () => {
      for (const controller of childControllersRef.current.values()) {
        controller.abort();
      }
      childControllersRef.current.clear();
    };
  }, [cacheKey]);

  const cachedPage = cacheKey ? cacheByKey[cacheKey] : undefined;
  const isRunningTask = task?.status === 'running' || task?.status === 'stopping';
  const taskToolSignature = `${task?.status ?? ''}:${task?.toolCalls ?? 0}:${task?.executionUsage?.toolAttempts ?? 0}:${task?.delegatedTasks?.length ?? 0}`;

  // Lazy-fetch execution-items ONLY when active; preserve previous items during refresh (zero skeleton flash)
  useEffect(() => {
    if (!active || !task || !cacheKey || !executionApi?.executionItems) return;
    const controller = new AbortController();
    setLoading(true);
    setFetchError(false);

    void executionApi
      .executionItems(task.id, undefined, controller.signal)
      .then(page => {
        if (controller.signal.aborted) return;
        setCacheByKey(prev => {
          const existing = prev[cacheKey];
          if (existing && page.nextCursor && page.items.length > 0) {
            const boundary = page.items.at(-1)!;
            const idx = existing.items.findIndex(item => item.id === boundary.id);
            if (idx >= 0) {
              return {
                ...prev,
                [cacheKey]: {
                  items: [...page.items, ...existing.items.slice(idx + 1)],
                  nextCursor: existing.nextCursor,
                  loaded: true,
                },
              };
            }
          }
          return {
            ...prev,
            [cacheKey]: {
              items: page.items,
              nextCursor: page.nextCursor,
              loaded: true,
            },
          };
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) setFetchError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [active, task?.id, cacheKey, executionApi, reloadSeq, isRunningTask, taskToolSignature]);

  const loadEarlier = async () => {
    if (!task || !cacheKey || !executionApi?.executionItems || !cachedPage?.nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await executionApi.executionItems(task.id, cachedPage.nextCursor);
      setCacheByKey(prev => {
        const existing = prev[cacheKey];
        if (!existing) return prev;
        return {
          ...prev,
          [cacheKey]: {
            items: [...existing.items, ...page.items],
            nextCursor: page.nextCursor,
            loaded: true,
          },
        };
      });
    } catch {
      setFetchError(true);
    } finally {
      setLoadingMore(false);
    }
  };

  // Merge fetched execution-items with live SSE activity events
  const mergedItems = useMemo(() => {
    if (!task) return [];
    const live = (task.activityEvents ?? []).flatMap(event =>
      event.payload.executionItem ? [event.payload.executionItem] : [],
    );
    const byId = new Map<string, ExecutionItem>();
    for (const item of [...[...(cachedPage?.items ?? [])].reverse(), ...live]) {
      const existing = byId.get(item.id);
      if (!existing || item.revision >= existing.revision) byId.set(item.id, item);
    }
    return [...byId.values()].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  }, [task, cachedPage?.items]);

  const built = useMemo(() => {
    if (!task) return null;
    return buildTaskTraceSpans({
      task,
      executionItems: mergedItems,
      delegatedDetails,
      loadingChildIds,
    });
  }, [task, mergedItems, delegatedDetails, loadingChildIds]);

  const handleExpandSpan = (span: AgentTraceSpan) => {
    const meta = span.meta;
    if (!task || !meta || meta.kind !== 'subagent' || !readDelegatedTaskDetail) return;
    if (meta.hasLoadedSteps || delegatedDetails[meta.childId] || loadingChildIds.has(meta.childId)) return;

    const controller = new AbortController();
    childControllersRef.current.set(meta.childId, controller);
    setLoadingChildIds(prev => new Set([...prev, meta.childId]));

    void readDelegatedTaskDetail(meta.taskId, meta.childId, undefined, controller.signal)
      .then(detail => {
        if (controller.signal.aborted) return;
        setDelegatedDetails(prev => ({ ...prev, [meta.childId]: detail }));
      })
      .catch(() => {
        /* Keep span expandable so user can retry on next click. */
      })
      .finally(() => {
        childControllersRef.current.delete(meta.childId);
        if (!controller.signal.aborted) {
          setLoadingChildIds(prev => {
            if (!prev.has(meta.childId)) return prev;
            const next = new Set(prev);
            next.delete(meta.childId);
            return next;
          });
        }
      });
  };

  const handleSelectSpan = (span: AgentTraceSpan) => {
    const meta = span.meta;
    if (!meta) return;
    if (meta.kind === 'subagent' || meta.kind === 'subagent_step') {
      onSelectSubagent?.(meta.taskId, meta.childId);
      return;
    }
    if (meta.kind === 'execution_item') {
      setSelectedItemId(prev => (prev === meta.itemId ? null : meta.itemId));
    }
  };

  const selectedItem = selectedItemId ? (mergedItems.find(item => item.id === selectedItemId) ?? null) : null;
  const selectedItemDetail = selectedItem ? itemDetails[selectedItem.id] : undefined;

  const handleLoadItemDetail = (item: ExecutionItem) => {
    if (!executionApi?.executionItem || itemDetails[item.id]?.loading) return;
    setItemDetails(prev => ({ ...prev, [item.id]: { loading: true, error: false } }));
    void executionApi
      .executionItem(item.taskId, item.id)
      .then(detail => {
        setItemDetails(prev => ({
          ...prev,
          [item.id]: {
            loading: false,
            error: false,
            input: detail.input ? formatRawJson(detail.input) : undefined,
            output: detail.output ? formatRawJson(detail.output) : undefined,
          },
        }));
      })
      .catch(() => {
        setItemDetails(prev => ({ ...prev, [item.id]: { loading: false, error: true } }));
      });
  };

  if (!task || !built) {
    return (
      <div className="flex flex-1 items-center justify-center bg-transparent p-6">
        <div className="kb-reading-sheet max-w-72 rounded-kb-panel p-6 text-center">
          <Activity aria-hidden className="mx-auto mb-2.5 size-6 text-kb-ink-3" />
          <h3 className="m-0 text-[13.5px] font-semibold text-kb-ink">暂无执行轨迹</h3>
          <p className="m-0 mt-1.5 text-xs leading-5 text-kb-ink-2">
            发起任务后，可在此查看模型调用、工具执行与并行子智能体的时间分布。
          </p>
        </div>
      </div>
    );
  }

  const subagentCount = task.delegatedTasks?.length ?? 0;
  const durationLabel = formatCompactDuration(task.activeMillis ?? 0);
  const summaryStats = [
    durationLabel ? `总耗时 ${durationLabel}` : null,
    subagentCount > 0 ? `${subagentCount} 子智能体` : null,
    `模型 ${built.modelAttempts} 次`,
    `工具 ${built.toolAttempts} 次`,
    built.totalTokens ? `${built.totalTokens.toLocaleString('zh-CN')} tok` : null,
  ].filter(Boolean);

  const footerText = [
    `模型 ${built.modelAttempts} 次 · 工具 ${built.toolAttempts} 次`,
    built.totalTokens ? `${built.totalTokens.toLocaleString('zh-CN')} tok` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const selectedFilePreview = selectedItem
    ? extractWorkspaceFilePreview(selectedItem.name, selectedItem.preview, selectedItem.workspacePath)
    : null;
  const selectedFilePath = selectedItem?.workspacePath || selectedFilePreview?.filePath || null;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-transparent">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-x-hidden overflow-y-auto px-4 py-3.5">
        {/* Top Metrics Strip */}
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <div className="kb-tabular flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-kb-ink-2">
            {summaryStats.map((stat, idx) => (
              <span key={stat} className={cn(idx === 0 && 'font-semibold text-kb-ink')}>
                {idx > 0 ? `· ${stat}` : stat}
              </span>
            ))}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {loading && (
              <span role="status" className="inline-flex items-center gap-1 text-[11.5px] text-kb-ink-2">
                <Spinner size="sm" className="text-kb-amber" />
                同步中
              </span>
            )}
            {cachedPage?.nextCursor && (
              <Button
                size="xs"
                variant="ghost"
                loading={loadingMore}
                className="h-6 px-2 text-[11.5px] text-kb-ink-2 hover:text-kb-ink"
                onClick={() => void loadEarlier()}
              >
                加载更早步骤
              </Button>
            )}
          </div>
        </div>

        {fetchError && built.spans.length === 0 && (
          <InlineNotice
            tone="error"
            action={
              <Button size="sm" variant="ghost" onClick={() => setReloadSeq(value => value + 1)}>
                重试
              </Button>
            }
          >
            无法读取执行轨迹，请稍后重试。
          </InlineNotice>
        )}

        {/* Native Cuelark TraceWaterfall */}
        <TraceWaterfall
          spans={built.spans}
          active={active}
          selectedSpanId={selectedItem ? `item:${selectedItem.id}` : null}
          onSelectSpan={handleSelectSpan}
          onExpandSpan={handleExpandSpan}
          summaryFooter={footerText}
        />

        {/* Selected Execution Item Inspector Card */}
        {selectedItem && (
          <section
            aria-label="步骤详情"
            className="kb-reading-sheet grid min-w-0 max-w-full grid-cols-1 gap-2 rounded-kb-tile p-3.5 text-xs"
          >
            <div className="flex min-w-0 items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className={cn(
                    'min-w-0 truncate font-semibold',
                    isExecutionFailure(selectedItem.status) ? 'text-kb-danger' : 'text-kb-ink',
                  )}
                >
                  {selectedItem.displayLabel?.trim() || selectedItem.name}
                </span>
                {executionStatusLabels[selectedItem.status] && (
                  <span className="shrink-0 rounded-full bg-kb-well px-2 py-0.5 text-[11px] text-kb-ink-2">
                    {executionStatusLabels[selectedItem.status]}
                  </span>
                )}
                {formatExecutionDuration(selectedItem.durationMillis) && (
                  <span className="kb-tabular shrink-0 text-[11px] text-kb-ink-2">
                    {formatExecutionDuration(selectedItem.durationMillis)}
                  </span>
                )}
              </div>
              <button
                type="button"
                aria-label="关闭步骤详情"
                onClick={() => setSelectedItemId(null)}
                className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-kb-ink-2 hover:bg-kb-well hover:text-kb-ink"
              >
                <X aria-hidden className="size-3.5" />
              </button>
            </div>

            {cleanPreview(selectedItem.preview) && (
              <p className="m-0 min-w-0 break-words [overflow-wrap:anywhere] text-kb-ink-2">
                输入摘要：{cleanPreview(selectedItem.preview)}
              </p>
            )}
            {cleanPreview(selectedItem.outputPreview) && (
              <p
                className={cn(
                  'm-0 min-w-0 break-words [overflow-wrap:anywhere]',
                  isExecutionFailure(selectedItem.status) ? 'text-kb-danger' : 'text-kb-ink-2',
                )}
              >
                返回摘要：{cleanPreview(selectedItem.outputPreview)}
              </p>
            )}

            <div className="flex min-w-0 flex-wrap items-center gap-2 pt-0.5">
              {selectedFilePath && onOpenWorkspaceFile && (
                <Button
                  size="xs"
                  variant="outline"
                  className="h-7 gap-1 rounded-full text-xs"
                  onClick={() => onOpenWorkspaceFile(task.id, selectedFilePath)}
                >
                  <FileCode2 aria-hidden className="size-3.5" />
                  在文件中查看
                  <ArrowUpRight aria-hidden className="size-3" />
                </Button>
              )}
              {executionApi?.executionItem && !selectedItemDetail?.input && !selectedItemDetail?.output && (
                <Button
                  size="xs"
                  variant="ghost"
                  loading={Boolean(selectedItemDetail?.loading)}
                  className="h-7 px-2 text-xs text-kb-ink-2 hover:text-kb-ink"
                  onClick={() => handleLoadItemDetail(selectedItem)}
                >
                  查看完整参数与返回
                </Button>
              )}
            </div>

            {selectedItemDetail?.error && (
              <p role="alert" className="m-0 text-xs text-kb-danger">
                详情暂时无法加载。
              </p>
            )}

            {selectedItemDetail?.input && (
              <pre className="m-0 max-h-40 min-w-0 max-w-full overflow-auto rounded-kb-ribbon bg-kb-well/70 p-2.5 font-mono text-[11px] leading-5 text-kb-ink">
                {selectedItemDetail.input}
              </pre>
            )}
            {selectedItemDetail?.output && (
              <pre className="m-0 max-h-40 min-w-0 max-w-full overflow-auto rounded-kb-ribbon bg-kb-well/70 p-2.5 font-mono text-[11px] leading-5 text-kb-ink">
                {selectedItemDetail.output}
              </pre>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
