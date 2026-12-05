import type { BackendComponents } from '@dontskb/api-client';
import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { ArrowUpRight, ChevronDown, FileCode2, Globe, Minimize2, Search } from 'lucide-react';
import { formatLocalDateTime24 } from '../../../ui/format-utils';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../cuelark/collapsible';
import { Terminal } from '../cuelark/terminal';
import { type ExecutionApi, type ExecutionItem, executionStatusLabels } from './execution-grouping';
import { cleanPreview, type DiagnosticEntry, type ParsedExecutionDetail, safeHttpUrl } from './execution-semantics';
import { InterimMarkdown } from './message-history';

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

export function SemanticDetailBody({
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

export function RawPayloadSections({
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

export function ExecutionCompactionItem({
  item,
  api,
  detail,
  error,
  open,
  setOpen,
  retryDetail,
  showHistoryMetadata,
  inTimelineRail,
}: {
  item: ExecutionItem;
  api?: ExecutionApi | undefined;
  detail?: BackendComponents['schemas']['AgentExecutionItemDetail'] | undefined;
  error: boolean;
  open: boolean;
  setOpen: (open: boolean) => void;
  retryDetail: () => void;
  showHistoryMetadata: boolean;
  inTimelineRail: boolean;
}) {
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
          {detail?.outputTruncated && <p className="m-0 text-[11px] text-muted-foreground">摘要较长，显示部分内容。</p>}
          {showHistoryMetadata && Number.isFinite(startedAt.getTime()) && (
            <time dateTime={item.startedAt} className="block text-[11px] text-muted-foreground">
              {formatLocalDateTime24(startedAt, 'zh-CN')}
            </time>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
