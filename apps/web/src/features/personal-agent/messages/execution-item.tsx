import type { BackendComponents } from '@dontskb/api-client';
import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query';
import { ArrowUpRight, ChevronDown, FileCode2, Globe, Minimize2, Search } from 'lucide-react';
import { useContext, useEffect, useMemo, useState } from 'react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../cuelark/collapsible';
import { Terminal } from '../cuelark/terminal';
import type { PersonalAgentApi } from '../personal-agent-api';
import {
  cleanPreview,
  type DiagnosticEntry,
  extractInlineExitCode,
  extractWorkspaceFilePreview,
  formatHumanExecutionPreview,
  formatRawJson,
  type ParsedExecutionDetail,
  parseExecutionDetail,
  resolveToolIcon,
  safeHttpUrl,
} from './execution-semantics';
import { InterimMarkdown } from './message-history';

const apiIds = new WeakMap<object, number>();
let nextApiId = 1;
function executionApiKey(api?: ExecutionApi): number {
  if (!api) return 0;
  let id = apiIds.get(api);
  if (!id) {
    id = nextApiId++;
    apiIds.set(api, id);
  }
  return id;
}

export type ExecutionItem = BackendComponents['schemas']['AgentExecutionItem'];
export type ExecutionApi = Pick<PersonalAgentApi, 'executionItems' | 'executionItem'> &
  Partial<Pick<PersonalAgentApi, 'messagePage'>>;

export const executionStatusLabels: Record<ExecutionItem['status'], string> = {
  running: '执行中',
  waiting_confirmation: '待确认',
  completed: '',
  failed: '失败',
  needs_correction: '需修正',
  rejected: '已拒绝',
  interrupted: '已中断',
  unknown: '结果待核实',
  final_candidate: '',
};

export const BATCHABLE_READ_TOOLS = new Set([
  'read_document_blocks',
  'read_block_source',
  'read_document',
  'search_knowledge',
  'read_capture',
  'search_references',
  'open_reference',
  'read_execution_result',
  'read_file',
  'list_files',
  'glob_files',
  'grep_files',
  'tavily_search',
  'tavily_extract',
  'tavily_crawl',
  'list_connection_tools',
  'list_connection_actions',
  'query_connection',
  'get_document_capabilities',
  'inspect_document_artifact',
  'inspect_document_candidate',
]);

export type ExecutionTimelineEntry =
  | { kind: 'single'; id: string; item: ExecutionItem }
  | { kind: 'batch'; id: string; toolName: string; items: ExecutionItem[]; totalDurationMillis: number };

export function isBatchableReadTool(item: ExecutionItem): boolean {
  if (item.kind !== 'tool' || item.status !== 'completed') return false;
  if (typeof item.batchable === 'boolean') return item.batchable;
  return BATCHABLE_READ_TOOLS.has(item.name);
}

/** Merge 2+ consecutive completed read-only calls of the exact same tool name into one collapsible batch. */
export function groupExecutionItems(items: readonly ExecutionItem[]): ExecutionTimelineEntry[] {
  const entries: ExecutionTimelineEntry[] = [];
  let index = 0;
  while (index < items.length) {
    const current = items[index]!;
    if (isBatchableReadTool(current)) {
      let end = index + 1;
      while (end < items.length && isBatchableReadTool(items[end]!) && items[end]!.name === current.name) {
        end++;
      }
      if (end - index >= 2) {
        const run = items.slice(index, end);
        const totalDurationMillis = run.reduce(
          (sum, entry) => sum + (entry.durationMillis > 0 ? entry.durationMillis : 0),
          0,
        );
        entries.push({
          kind: 'batch',
          id: `batch:${current.id}:${run.at(-1)!.id}`,
          toolName: current.name,
          items: run,
          totalDurationMillis,
        });
        index = end;
        continue;
      }
    }
    entries.push({ kind: 'single', id: current.id, item: current });
    index++;
  }
  return entries;
}

export function formatExecutionDuration(durationMillis: number): string | null {
  if (!Number.isFinite(durationMillis) || durationMillis <= 0) return null;
  if (durationMillis < 100) return `${Math.round(durationMillis)}ms`;
  return `${(durationMillis / 1000).toFixed(1)}s`;
}

export function isExecutionFailure(status: ExecutionItem['status']) {
  return status === 'failed' || status === 'needs_correction' || status === 'rejected';
}

function extractCompactionSummary(output?: string, fallbackPreview?: string): string {
  const raw = output?.trim() ?? '';
  if (raw) {
    if (raw.startsWith('{')) {
      try {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        for (const key of ['summary', 'content', 'text']) {
          if (typeof parsed[key] === 'string' && parsed[key].trim()) {
            return parsed[key].trim();
          }
        }
      } catch {
        // Fall through to plain Markdown text.
      }
    }
    return raw;
  }
  return fallbackPreview?.trim() ?? '';
}

function DiagnosticsBlock({ entries }: { entries: DiagnosticEntry[] }) {
  if (!entries.length) return null;
  return (
    <div
      data-slot="execution-diagnostics"
      className="min-w-0 space-y-1 rounded-[12px] bg-kb-warning-tint/75 px-3.5 py-2.5 text-xs [overflow-wrap:anywhere]"
    >
      {entries.map((entry, idx) => (
        <div key={`${entry.path ?? ''}:${idx}`} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 leading-5">
          {entry.path && <code className="font-mono text-[11px] font-medium text-kb-warning">{entry.path}</code>}
          <span className="text-kb-fg">{entry.message}</span>
          {entry.expected && <span className="text-kb-fg-muted">（期望：{entry.expected}）</span>}
        </div>
      ))}
    </div>
  );
}

function SemanticDetailBody({
  parsed,
  item,
  failed,
  onOpenWorkspaceFile,
}: {
  parsed: ParsedExecutionDetail;
  item: ExecutionItem;
  failed: boolean;
  onOpenWorkspaceFile?: ((filePath: string) => void) | undefined;
}) {
  if (parsed.kind === 'terminal') {
    const exitLabel =
      parsed.exitCode !== null
        ? `exit ${parsed.exitCode}`
        : item.status === 'running'
          ? '运行中'
          : failed
            ? executionStatusLabels[item.status] || '失败'
            : item.status === 'completed'
              ? '已完成'
              : executionStatusLabels[item.status] || '待核实';
    return (
      <div className="min-w-0 space-y-2">
        <Terminal
          data-detail-view="terminal"
          title={exitLabel}
          streaming={item.status === 'running'}
          lines={[
            ...(parsed.command ? ['$ ' + parsed.command] : []),
            ...(parsed.stdout ? parsed.stdout.split('\n') : []),
            ...(parsed.stderr ? ['标准错误', ...parsed.stderr.split('\n')] : []),
            ...(!parsed.stdout && !parsed.stderr ? [item.status === 'running' ? '等待命令输出…' : '未记录输出。'] : []),
          ]}
        />
        <DiagnosticsBlock entries={parsed.diagnostics} />
      </div>
    );
  }

  if (parsed.kind === 'file') {
    const hasEditDiff = parsed.mode === 'edit' && (parsed.oldCode !== undefined || parsed.newCode !== undefined);
    const hasCode = parsed.code !== undefined;
    return (
      <div className="min-w-0 space-y-2">
        <div data-detail-view="file" className="kb-reading-sheet min-w-0 overflow-hidden rounded-[12px]">
          <div className="flex min-w-0 items-center justify-between gap-2 border-b-[0.5px] border-kb-hairline bg-kb-well/50 px-3.5 py-2 text-[11.5px]">
            <span className="flex min-w-0 items-center gap-1.5">
              <FileCode2 aria-hidden className="size-3! shrink-0 text-kb-ink-2" />
              <code className="min-w-0 truncate font-mono text-kb-ink">{parsed.filePath || '工作区文件'}</code>
              {parsed.rangeLabel && <span className="kb-tabular shrink-0 text-kb-ink-3">{parsed.rangeLabel}</span>}
            </span>
            {onOpenWorkspaceFile && parsed.filePath && (
              <button
                type="button"
                onClick={() => onOpenWorkspaceFile(parsed.filePath)}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border-0 bg-transparent px-2 py-0.5 text-[11px] font-medium text-kb-amber transition-colors hover:bg-kb-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-ring"
              >
                <span>查看文件</span>
                <ArrowUpRight aria-hidden className="size-3!" />
              </button>
            )}
          </div>
          {hasEditDiff ? (
            <div className="divide-y-[0.5px] divide-kb-hairline font-mono text-[11.5px] leading-5">
              {parsed.oldCode !== undefined && (
                <div className="bg-kb-danger-tint/40 px-3.5 py-2.5">
                  <p className="m-0 mb-1 font-kb-ui text-[11px] font-medium text-kb-danger">替换前</p>
                  <pre className="m-0 max-h-40 overflow-auto whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-kb-ink">
                    {parsed.oldCode || '(空)'}
                  </pre>
                </div>
              )}
              {parsed.newCode !== undefined && (
                <div className="bg-kb-success-tint/40 px-3.5 py-2.5">
                  <p className="m-0 mb-1 font-kb-ui text-[11px] font-medium text-kb-success">替换后</p>
                  <pre className="m-0 max-h-48 overflow-auto whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-kb-ink">
                    {parsed.newCode || '(空)'}
                  </pre>
                </div>
              )}
            </div>
          ) : hasCode ? (
            <pre className="m-0 max-h-60 overflow-auto whitespace-pre-wrap break-words [overflow-wrap:anywhere] px-3.5 py-2.5 font-mono text-[11.5px] leading-5 text-kb-ink">
              {parsed.code || '(空文件)'}
            </pre>
          ) : (
            <p className="m-0 break-words [overflow-wrap:anywhere] px-3.5 py-2.5 text-xs text-kb-ink-2">
              {parsed.note || (item.status === 'running' ? '正在处理文件内容…' : '已记录文件操作。')}
            </p>
          )}
          {parsed.note && (hasEditDiff || hasCode) && (
            <p className="m-0 break-words [overflow-wrap:anywhere] border-t-[0.5px] border-kb-hairline px-3.5 py-2 text-[11.5px] text-kb-ink-2">
              {parsed.note}
            </p>
          )}
        </div>
        <DiagnosticsBlock entries={parsed.diagnostics} />
      </div>
    );
  }

  if (parsed.kind === 'search') {
    return (
      <div className="min-w-0 space-y-2">
        <div
          data-detail-view="search"
          className="min-w-0 space-y-2 overflow-hidden rounded-[12px] bg-kb-well/55 p-3 text-xs"
        >
          {(parsed.query || parsed.urls.length > 0) && (
            <div className="flex min-w-0 flex-wrap items-center gap-1.5 border-b-[0.5px] border-kb-hairline pb-2">
              {parsed.query && (
                <span className="kb-glass-chrome inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-0.5 text-kb-ink">
                  <Search aria-hidden className="size-3! shrink-0 text-kb-ink-3" />
                  <span className="min-w-0 truncate">{parsed.query}</span>
                </span>
              )}
              {parsed.urls.map(rawUrl => {
                const safe = safeHttpUrl(rawUrl);
                return safe ? (
                  <a
                    key={rawUrl}
                    href={safe}
                    target="_blank"
                    rel="noopener noreferrer"
                    referrerPolicy="no-referrer"
                    className="kb-glass-chrome inline-flex max-w-full items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[11px] text-kb-amber hover:underline"
                  >
                    <Globe aria-hidden className="size-3! shrink-0" />
                    <span className="min-w-0 truncate">{rawUrl}</span>
                  </a>
                ) : (
                  <span
                    key={rawUrl}
                    className="kb-glass-chrome inline-flex max-w-full items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[11px] text-kb-ink-2"
                  >
                    <Globe aria-hidden className="size-3! shrink-0" />
                    <span className="min-w-0 truncate">{rawUrl}</span>
                  </span>
                );
              })}
            </div>
          )}
          {parsed.items.length > 0 && (
            <ul className="m-0 list-none space-y-1.5 p-0">
              {parsed.items.map((entry, idx) => (
                <li
                  key={`${entry.url ?? entry.title}:${idx}`}
                  className="min-w-0 rounded-[12px] bg-kb-reading-surface px-3.5 py-2.5"
                >
                  <div className="flex min-w-0 items-baseline justify-between gap-2">
                    {entry.url ? (
                      <a
                        href={entry.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        referrerPolicy="no-referrer"
                        className="min-w-0 truncate font-medium text-kb-ink hover:text-kb-amber hover:underline"
                      >
                        {entry.title}
                      </a>
                    ) : (
                      <span className="min-w-0 truncate font-medium text-kb-ink">{entry.title}</span>
                    )}
                    {entry.domain && <span className="shrink-0 text-[11px] text-kb-ink-3">{entry.domain}</span>}
                  </div>
                  {entry.snippet && (
                    <p className="m-0 mt-0.5 line-clamp-2 break-words [overflow-wrap:anywhere] leading-5 text-kb-ink-2">
                      {entry.snippet}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
          {parsed.excerpt && (
            <p className="m-0 max-h-48 overflow-auto whitespace-pre-wrap break-words [overflow-wrap:anywhere] leading-5 text-kb-fg-muted">
              {parsed.excerpt}
            </p>
          )}
          {parsed.items.length === 0 && !parsed.excerpt && parsed.diagnostics.length === 0 && (
            <p className="m-0 text-kb-fg-faint">
              {item.status === 'running' ? '正在检索结果…' : '暂无可读摘要，可展开下方原始返回查看。'}
            </p>
          )}
        </div>
        <DiagnosticsBlock entries={parsed.diagnostics} />
      </div>
    );
  }

  return <DiagnosticsBlock entries={parsed.diagnostics} />;
}

function RawPayloadSections({
  input,
  output,
  failed,
}: {
  input: string | undefined;
  output: string | undefined;
  failed: boolean;
}) {
  if (input === undefined && output === undefined) return null;
  return (
    <div data-slot="execution-raw-detail" className="grid min-w-0 grid-cols-1 gap-2.5">
      {input !== undefined && (
        <section className="grid min-w-0 grid-cols-1 gap-1">
          <h4 className="cue-label m-0">参数</h4>
          <pre className="m-0 max-h-48 min-w-0 max-w-full overflow-auto whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded-[12px] bg-kb-well/65 p-3 font-mono text-[11.5px] leading-5 text-foreground">
            {input}
          </pre>
        </section>
      )}
      {output !== undefined && (
        <section className="grid min-w-0 grid-cols-1 gap-1">
          <h4 className={cn('cue-label m-0', failed && 'text-destructive')}>{failed ? '错误' : '结果'}</h4>
          <pre
            className={cn(
              'm-0 max-h-48 min-w-0 max-w-full overflow-auto whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded-[12px] bg-kb-well/65 p-3 font-mono text-[11.5px] leading-5 text-foreground',
              failed && 'bg-kb-danger-tint/45 text-destructive',
            )}
          >
            {output}
          </pre>
        </section>
      )}
    </div>
  );
}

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
    const metricPreview = cleanPreview(item.preview);
    const isRunning = item.status === 'running';
    const summaryText = detail ? extractCompactionSummary(detail.output, item.outputPreview) : '';
    const startedAt = new Date(item.startedAt);
    return (
      <Collapsible
        open={open}
        onOpenChange={setOpen}
        data-slot="execution-compaction"
        data-status={item.status}
        className="group/compaction min-w-0 text-xs text-muted-foreground"
      >
        <CollapsibleTrigger
          type="button"
          data-slot="execution-compaction-trigger"
          className="flex min-h-7 w-full min-w-0 cursor-pointer items-center gap-2 rounded-full border-0 bg-transparent px-2 py-0.5 text-left text-[13px] text-muted-foreground outline-none transition-colors hover:bg-kb-well/70 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
        >
          {isRunning && !inTimelineRail ? (
            <Spinner size="sm" className="shrink-0 text-kb-amber" label="正在压缩上下文" />
          ) : (
            <Minimize2
              aria-hidden
              className={cn('size-3.5! shrink-0', isRunning ? 'text-kb-amber' : 'text-muted-foreground/80')}
            />
          )}
          <span className="shrink-0 font-medium text-foreground/85">
            {isRunning ? '正在自动压缩较早上下文' : '已自动压缩较早上下文'}
          </span>
          {metricPreview && <span className="min-w-0 truncate text-xs text-muted-foreground">· {metricPreview}</span>}
          <ChevronDown
            aria-hidden
            className="ms-auto size-3.5! shrink-0 text-muted-foreground/75 transition-transform duration-200 ease-cue group-data-[state=open]/compaction:rotate-180"
          />
        </CollapsibleTrigger>
        <CollapsibleContent className="min-w-0">
          <div className="mt-1 ms-1 min-w-0 space-y-2 border-s-[0.5px] border-dashed border-kb-hairline ps-3 py-1.5">
            {error ? (
              <div role="alert" className="flex items-center gap-2 text-xs text-muted-foreground">
                摘要暂时无法加载。
                <Button size="sm" variant="ghost" onClick={retryDetail}>
                  重试
                </Button>
              </div>
            ) : !detail ? (
              api?.executionItem ? (
                <div role="status" className="space-y-1.5 text-xs text-muted-foreground">
                  <Skeleton className="h-3 w-44" />
                  <p className="m-0 flex items-center gap-1.5">
                    <Spinner />
                    正在读取压缩摘要…
                  </p>
                </div>
              ) : item.outputPreview.trim() ? (
                <InterimMarkdown text={item.outputPreview} />
              ) : (
                <p className="m-0 text-xs text-muted-foreground">详情暂不可用</p>
              )
            ) : summaryText ? (
              <InterimMarkdown text={summaryText} />
            ) : (
              <p className="m-0 text-xs text-muted-foreground">未记录压缩摘要。</p>
            )}
            {detail?.outputTruncated && (
              <p className="m-0 text-[11px] text-muted-foreground">摘要较长，显示部分内容。</p>
            )}
            {showHistoryMetadata && Number.isFinite(startedAt.getTime()) && (
              <time dateTime={item.startedAt} className="block text-[11px] text-muted-foreground">
                {startedAt.toLocaleString('zh-CN', { hour12: false })}
              </time>
            )}
          </div>
        </CollapsibleContent>
      </Collapsible>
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
              <time dateTime={item.startedAt}>{startedAt.toLocaleString('zh-CN', { hour12: false })}</time>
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
