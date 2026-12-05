import type { BackendComponents } from '@dontskb/api-client';
import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import { useContext, useEffect, useMemo, useState } from 'react';
import { formatLocalDateTime24 } from '../../../ui/format-utils';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../cuelark/collapsible';
import { ExecutionCompactionItem, RawPayloadSections, SemanticDetailBody } from './execution-detail-views';
import {
  type ExecutionApi,
  type ExecutionItem,
  executionApiKey,
  executionStatusLabels,
  formatExecutionDuration,
  isExecutionFailure,
} from './execution-grouping';
import {
  cleanPreview,
  extractInlineExitCode,
  extractWorkspaceFilePreview,
  formatHumanExecutionPreview,
  formatRawJson,
  parseExecutionDetail,
  resolveToolIcon,
} from './execution-semantics';
import { InterimMarkdown } from './message-history';

export {
  BATCHABLE_READ_TOOLS,
  type ExecutionApi,
  type ExecutionItem,
  type ExecutionTimelineEntry,
  executionStatusLabels,
  formatExecutionDuration,
  groupExecutionItems,
  isBatchableReadTool,
  isExecutionFailure,
} from './execution-grouping';

export function ExecutionItemView({
  item,
  api,
  label,
  scope,
  visible = true,
  showHistoryMetadata = false,
  sandboxExitCode,
  compactBatchChild = false,
  batchIndex,
  inTimelineRail = false,
  controlledOpen,
  onControlledOpenChange,
  onOpenWorkspaceFile,
}: {
  item: ExecutionItem;
  api?: ExecutionApi | undefined;
  label: string;
  scope?: string | undefined;
  visible?: boolean;
  showHistoryMetadata?: boolean;
  sandboxExitCode?: number | null | undefined;
  compactBatchChild?: boolean | undefined;
  batchIndex?: number | undefined;
  inTimelineRail?: boolean | undefined;
  controlledOpen?: boolean | undefined;
  onControlledOpenChange?: ((open: boolean) => void) | undefined;
  onOpenWorkspaceFile?: ((filePath: string) => void) | undefined;
}) {
  const outerQueryClient = useContext(QueryClientContext);
  const [fallbackQueryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  const queryClient = outerQueryClient ?? fallbackQueryClient;

  const failed = item.kind === 'tool' && isExecutionFailure(item.status);
  const failureRevision = failed ? item.revision : 0;
  const [choice, setChoice] = useState<{ failureRevision: number; open: boolean }>();
  const open =
    controlledOpen !== undefined ? controlledOpen : choice?.failureRevision === failureRevision ? choice.open : failed;
  function setOpen(value: boolean) {
    if (onControlledOpenChange) {
      onControlledOpenChange(value);
      return;
    }
    setChoice({ failureRevision, open: value });
  }

  const queryKey = useMemo(
    () =>
      [
        'personal-agent',
        'execution-item',
        scope ?? '',
        executionApiKey(api),
        item.taskId,
        item.id,
        item.revision,
      ] as const,
    [scope, api, item.taskId, item.id, item.revision],
  );
  const queryEnabled = open && visible && Boolean(api?.executionItem);
  const detailQuery = useQuery<BackendComponents['schemas']['AgentExecutionItemDetail']>(
    {
      queryKey,
      queryFn: async ({ signal }) => {
        try {
          const value = await api!.executionItem(item.taskId, item.id, signal);
          if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
          return value;
        } catch (caught) {
          if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
          throw caught;
        }
      },
      enabled: queryEnabled,
      staleTime: Number.POSITIVE_INFINITY,
      retry: false,
    },
    queryClient,
  );
  useEffect(() => {
    if (!queryEnabled) return;
    return () => {
      const state = queryClient.getQueryState(queryKey);
      if (state?.fetchStatus === 'fetching') {
        void queryClient.cancelQueries({ queryKey, exact: true });
      }
    };
  }, [queryClient, queryEnabled, queryKey]);
  const detail = detailQuery.data;
  const error = detailQuery.isError;
  const retryDetail = () => {
    void detailQuery.refetch();
  };

  const resolvedLabel = item.displayLabel?.trim() || label;

  if (item.kind === 'message') {
    const body = open && detail ? detail.output : item.preview;
    return (
      <div
        data-slot="execution-note"
        className="min-w-0 space-y-1 border-s-[0.5px] border-kb-hairline ps-3 text-muted-foreground"
      >
        <InterimMarkdown text={body} />
        {item.preview.length >= 500 && (
          <Button size="sm" variant="ghost" className="h-6 px-1.5 text-xs" onClick={() => setOpen(!open)}>
            {open ? '收起' : '展开说明'}
          </Button>
        )}
        {error && (
          <Button size="sm" variant="ghost" className="h-6 px-1.5 text-xs" onClick={retryDetail}>
            重新加载说明
          </Button>
        )}
      </div>
    );
  }

  if (item.kind === 'compaction') {
    return (
      <ExecutionCompactionItem
        item={item}
        api={api}
        detail={detail}
        error={error}
        open={open}
        setOpen={setOpen}
        retryDetail={retryDetail}
        showHistoryMetadata={showHistoryMetadata}
        inTimelineRail={inTimelineRail}
      />
    );
  }

  const isRunning = item.status === 'running';
  const toolStatus = failed ? 'error' : isRunning ? 'running' : item.status === 'completed' ? 'success' : 'pending';
  const { category: iconCategory, Icon: SemanticIcon } = resolveToolIcon(item.name, item.category);
  const inlinePreview = formatHumanExecutionPreview(item.name, item.preview);
  const previewFallback = !detail?.input && inlinePreview;
  const resultPreview = !detail?.output && cleanPreview(item.outputPreview);
  const file = extractWorkspaceFilePreview(item.name, item.preview, item.workspacePath);
  const exitCode =
    item.name === 'execute' || item.category === 'terminal'
      ? (item.exitCode ?? sandboxExitCode ?? extractInlineExitCode(item.outputPreview))
      : null;
  const startedAt = new Date(item.startedAt);
  const parsed = detail
    ? parseExecutionDetail(item.name, detail.input, detail.output, item.preview, {
        category: item.category,
        workspacePath: item.workspacePath,
        exitCode: item.exitCode,
      })
    : null;
  const hasRichSemantic = Boolean(parsed && parsed.kind !== 'generic');
  const statusLabel = executionStatusLabels[item.status] || '已返回';
  const visibleStatusPill = executionStatusLabels[item.status] || '';
  const description = resolvedLabel === item.name ? statusLabel : `${resolvedLabel} · ${statusLabel}`;
  const durationText = !isRunning ? formatExecutionDuration(item.durationMillis) : null;
  const formattedInput = detail?.input ? formatRawJson(detail.input) : undefined;
  const formattedOutput = detail?.output ? formatRawJson(detail.output) : undefined;
  const primaryText = compactBatchChild ? inlinePreview || `${resolvedLabel} #${(batchIndex ?? 0) + 1}` : resolvedLabel;

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      data-slot="execution-step"
      data-tool-name={item.name}
      data-status={toolStatus}
      className="group/step-row min-w-0"
    >
      <CollapsibleTrigger
        type="button"
        data-slot="execution-step-trigger"
        aria-description={description}
        className={cn(
          'flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg border-0 bg-transparent px-1.5 text-left outline-none transition-colors hover:bg-kb-well/55 focus-visible:ring-2 focus-visible:ring-ring/60',
          compactBatchChild
            ? 'min-h-6 py-0.5 text-xs text-muted-foreground hover:text-foreground'
            : 'min-h-7 py-0.5 text-[13px] text-foreground',
        )}
      >
        {!compactBatchChild && !inTimelineRail && (
          <span
            className={cn(
              'inline-flex shrink-0 items-center [&_svg]:size-3.5',
              isRunning ? 'text-kb-amber' : 'text-muted-foreground',
            )}
          >
            {isRunning ? (
              <Spinner size="sm" className="text-kb-amber" label="执行中" />
            ) : (
              <SemanticIcon aria-hidden data-tool-icon={iconCategory} />
            )}
          </span>
        )}
        <span
          className={cn(
            compactBatchChild ? 'min-w-0 flex-1 truncate' : 'min-w-0 truncate font-medium',
            failed ? 'text-destructive' : compactBatchChild ? 'text-muted-foreground' : 'text-foreground',
          )}
        >
          {primaryText}
        </span>
        {!compactBatchChild && inlinePreview && (
          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{inlinePreview}</span>
        )}
        <span
          className={cn(
            'flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground',
            !compactBatchChild && !inlinePreview && 'ms-auto',
          )}
        >
          {!isRunning && visibleStatusPill && (
            <span className={cn('text-[11px] font-medium', failed ? 'text-destructive' : 'text-muted-foreground')}>
              {visibleStatusPill}
            </span>
          )}
          {durationText && <span className="font-mono text-[11.5px] tabular-nums">{durationText}</span>}
          <ChevronDown
            aria-hidden
            className="size-3.5! shrink-0 text-muted-foreground/60 opacity-60 transition-[transform,opacity] duration-200 ease-cue group-hover/step-row:opacity-100 group-data-[state=open]/step-row:rotate-180 group-data-[state=open]/step-row:opacity-100"
          />
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent className="min-w-0">
        <div className="mt-1 ms-1 min-w-0 space-y-2.5 border-s-[0.5px] border-kb-hairline ps-3 py-1.5 text-xs">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-muted-foreground">
            <code
              data-slot="tool-raw-name"
              className="max-w-full truncate rounded-full bg-kb-well px-2 py-0.5 font-mono text-[11px] text-muted-foreground"
            >
              {item.name}
            </code>
            {exitCode != null && (
              <code
                data-slot="command-exit-badge"
                className={cn(
                  'kb-tabular rounded-full bg-kb-well px-2 py-0.5 font-mono text-[11px]',
                  exitCode !== 0 && 'bg-kb-danger-tint text-kb-danger',
                )}
              >
                exit {exitCode}
              </code>
            )}
            {item.errorCode && (
              <code className="break-all font-mono text-[11px] text-destructive">{item.errorCode}</code>
            )}
            {item.retryOf && <span className="break-all">再次执行 · 前次调用 {item.retryOf}</span>}
            {showHistoryMetadata && Number.isFinite(startedAt.getTime()) && (
              <time dateTime={item.startedAt}>{formatLocalDateTime24(startedAt, 'zh-CN')}</time>
            )}
            {file && onOpenWorkspaceFile && (
              <Button
                size="sm"
                variant="ghost"
                className="h-auto max-w-full px-1 py-0 text-[11px] break-all"
                onClick={() => onOpenWorkspaceFile(file.filePath)}
              >
                查看文件 {file.filePath}
              </Button>
            )}
          </div>

          {(previewFallback || resultPreview) && (
            <div className="grid min-w-0 grid-cols-1 gap-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">
              {previewFallback && <p className="m-0">调用摘要 · {previewFallback}</p>}
              {resultPreview && <p className={cn('m-0', failed && 'text-destructive')}>返回摘要 · {resultPreview}</p>}
            </div>
          )}

          {error ? (
            <div role="alert" className="flex items-center gap-2 text-xs text-muted-foreground">
              详情暂时无法加载。
              <Button size="sm" variant="ghost" onClick={retryDetail}>
                重试
              </Button>
            </div>
          ) : !detail ? (
            <div role="status" className="space-y-1.5 text-xs text-muted-foreground">
              {api?.executionItem ? (
                <>
                  <Skeleton className="h-3 w-44" />
                  <p className="m-0 flex items-center gap-1.5">
                    <Spinner />
                    正在读取详情…
                  </p>
                </>
              ) : (
                '详情暂不可用'
              )}
            </div>
          ) : !detail.input && !detail.output ? (
            <p className="m-0 text-xs text-muted-foreground">
              {isRunning ? '尚未返回结果…' : '未记录参数或文本返回。'}
            </p>
          ) : null}

          {parsed && (parsed.kind !== 'generic' || parsed.diagnostics.length > 0) && (
            <SemanticDetailBody parsed={parsed} item={item} failed={failed} onOpenWorkspaceFile={onOpenWorkspaceFile} />
          )}

          {(formattedInput !== undefined || formattedOutput !== undefined) &&
            (hasRichSemantic ? (
              <details className="group/raw text-xs text-muted-foreground">
                <summary className="w-fit cursor-pointer rounded-sm text-[11.5px] text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                  原始参数与返回
                </summary>
                <div className="pt-2">
                  <RawPayloadSections input={formattedInput} output={formattedOutput} failed={failed} />
                </div>
              </details>
            ) : (
              <RawPayloadSections input={formattedInput} output={formattedOutput} failed={failed} />
            ))}

          {detail?.inputTruncated && <p className="m-0 text-[11px] text-muted-foreground">输入较长，显示部分内容。</p>}
          {detail?.outputTruncated && <p className="m-0 text-[11px] text-muted-foreground">返回较长，显示部分内容。</p>}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

export function ExecutionBatchView({
  toolName,
  label,
  items,
  totalDurationMillis,
  api,
  scope,
  visible = true,
  showHistoryMetadata = false,
  inTimelineRail = false,
  controlledOpen,
  onControlledOpenChange,
  onOpenWorkspaceFile,
}: {
  toolName: string;
  label: string;
  items: readonly ExecutionItem[];
  totalDurationMillis: number;
  api?: ExecutionApi | undefined;
  scope?: string | undefined;
  visible?: boolean;
  showHistoryMetadata?: boolean;
  inTimelineRail?: boolean;
  controlledOpen?: boolean | undefined;
  onControlledOpenChange?: ((open: boolean) => void) | undefined;
  onOpenWorkspaceFile?: ((filePath: string) => void) | undefined;
}) {
  const [localOpen, setLocalOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : localOpen;
  const setOpen = onControlledOpenChange ?? setLocalOpen;
  const resolvedLabel = items[0]?.displayLabel?.trim() || label;
  const { category: iconCategory, Icon: SemanticIcon } = resolveToolIcon(toolName, items[0]?.category);
  const durationText = formatExecutionDuration(totalDurationMillis);

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      data-slot="execution-batch"
      data-tool-name={toolName}
      data-status="success"
      className="group/batch min-w-0"
    >
      <CollapsibleTrigger
        type="button"
        data-slot="execution-batch-trigger"
        className="flex min-h-7 w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg border-0 bg-transparent px-1.5 py-0.5 text-left text-[13px] text-foreground outline-none transition-colors hover:bg-kb-well/55 focus-visible:ring-2 focus-visible:ring-ring/60"
      >
        {!inTimelineRail && (
          <span className="inline-flex shrink-0 items-center text-muted-foreground [&_svg]:size-3.5">
            <SemanticIcon aria-hidden data-tool-icon={iconCategory} />
          </span>
        )}
        <span className="min-w-0 truncate font-medium text-foreground">
          {resolvedLabel} · {items.length} 次
        </span>
        {!open && (
          <span className="shrink-0 rounded-full bg-kb-well/80 px-1.5 py-0.5 text-[10.5px] font-medium text-kb-ink-2">
            已折叠
          </span>
        )}
        <span className="ms-auto flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
          {durationText && <span className="font-mono text-[11.5px] tabular-nums">{durationText}</span>}
          <ChevronDown
            aria-hidden
            className="size-3.5! shrink-0 text-muted-foreground/60 opacity-60 transition-[transform,opacity] duration-200 ease-cue group-hover/batch:opacity-100 group-data-[state=open]/batch:rotate-180 group-data-[state=open]/batch:opacity-100"
          />
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent className="min-w-0">
        <ul className="m-0 mt-1 ms-1 min-w-0 list-none space-y-0.5 border-s-[0.5px] border-kb-hairline ps-2.5 p-0">
          {items.map((child, idx) => (
            <li key={child.id} data-execution-record={child.id} data-execution-kind={child.kind} className="min-w-0">
              <ExecutionItemView
                item={child}
                api={api}
                scope={scope}
                label={resolvedLabel}
                visible={visible && open}
                showHistoryMetadata={showHistoryMetadata}
                compactBatchChild
                batchIndex={idx}
                onOpenWorkspaceFile={onOpenWorkspaceFile}
              />
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}
