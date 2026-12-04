import { Spinner } from '@dontskb/ui/kit/spinner';
import type { BackendComponents } from '@dontskb/api-client';
import { Button } from '@dontskb/ui/kit/button';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { ArrowUpRight, ChevronDown, FileCode2, Globe, Minimize2, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../cuelark/collapsible';
import { Terminal } from '../cuelark/terminal';
import { Tool } from '../cuelark/tool';
import type { PersonalAgentApi } from '../personal-agent-api';
import {
  cleanPreview,
  type DiagnosticEntry,
  extractInlineExitCode,
  extractWorkspaceFilePreview,
  formatRawJson,
  type ParsedExecutionDetail,
  parseExecutionDetail,
  resolveToolIcon,
  safeHttpUrl,
} from './execution-semantics';
import { InterimMarkdown } from './message-history';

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
      className="space-y-1 rounded-kb-control bg-kb-warning-tint/70 px-2.5 py-2 text-xs"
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
      <div className="space-y-2">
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
      <div className="space-y-2">
        <div data-detail-view="file" className="overflow-hidden rounded-kb-control bg-kb-surface shadow-kb-card">
          <div className="flex items-center justify-between gap-2 border-b border-kb-line/70 bg-kb-subtle/50 px-2.5 py-1.5 text-[11.5px]">
            <span className="flex min-w-0 items-center gap-1.5">
              <FileCode2 aria-hidden className="size-3! shrink-0 text-kb-fg-muted" />
              <code className="min-w-0 truncate font-mono text-kb-fg">{parsed.filePath || '工作区文件'}</code>
              {parsed.rangeLabel && <span className="shrink-0 text-kb-fg-faint">{parsed.rangeLabel}</span>}
            </span>
            {onOpenWorkspaceFile && parsed.filePath && (
              <button
                type="button"
                onClick={() => onOpenWorkspaceFile(parsed.filePath)}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded border-0 bg-transparent px-1.5 py-0.5 text-[11px] text-kb-primary transition-colors hover:bg-kb-tint hover:text-kb-tint-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-ring"
              >
                <span>查看文件</span>
                <ArrowUpRight aria-hidden className="size-3!" />
              </button>
            )}
          </div>
          {hasEditDiff ? (
            <div className="divide-y divide-kb-line font-mono text-[11.5px] leading-5">
              {parsed.oldCode !== undefined && (
                <div className="bg-kb-danger-tint/40 px-3 py-2">
                  <p className="m-0 mb-1 font-kb-ui text-[11px] font-medium text-kb-danger">替换前</p>
                  <pre className="m-0 max-h-40 overflow-auto whitespace-pre-wrap break-words text-kb-fg">
                    {parsed.oldCode || '(空)'}
                  </pre>
                </div>
              )}
              {parsed.newCode !== undefined && (
                <div className="bg-kb-success-tint/40 px-3 py-2">
                  <p className="m-0 mb-1 font-kb-ui text-[11px] font-medium text-kb-success">替换后</p>
                  <pre className="m-0 max-h-48 overflow-auto whitespace-pre-wrap break-words text-kb-fg">
                    {parsed.newCode || '(空)'}
                  </pre>
                </div>
              )}
            </div>
          ) : hasCode ? (
            <pre className="m-0 max-h-60 overflow-auto whitespace-pre-wrap break-words px-3 py-2 font-mono text-[11.5px] leading-5 text-kb-fg">
              {parsed.code || '(空文件)'}
            </pre>
          ) : (
            <p className="m-0 px-3 py-2 text-xs text-kb-fg-muted">
              {parsed.note || (item.status === 'running' ? '正在处理文件内容…' : '已记录文件操作。')}
            </p>
          )}
          {parsed.note && (hasEditDiff || hasCode) && (
            <p className="m-0 border-t border-kb-line px-3 py-1.5 text-[11.5px] text-kb-fg-muted">{parsed.note}</p>
          )}
        </div>
        <DiagnosticsBlock entries={parsed.diagnostics} />
      </div>
    );
  }

  if (parsed.kind === 'search') {
    return (
      <div className="space-y-2">
        <div data-detail-view="search" className="space-y-2 rounded-kb-control bg-kb-subtle/60 p-2.5 text-xs">
          {(parsed.query || parsed.urls.length > 0) && (
            <div className="flex flex-wrap items-center gap-1.5 border-b border-kb-line/70 pb-2">
              {parsed.query && (
                <span className="inline-flex max-w-full items-center gap-1.5 rounded-kb-menu-item bg-kb-surface px-2 py-0.5 text-kb-fg shadow-kb-card">
                  <Search aria-hidden className="size-3! shrink-0 text-kb-fg-faint" />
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
                    className="inline-flex max-w-full items-center gap-1 rounded-kb-menu-item bg-kb-surface px-2 py-0.5 font-mono text-[11px] text-kb-accent shadow-kb-card hover:underline"
                  >
                    <Globe aria-hidden className="size-3! shrink-0" />
                    <span className="min-w-0 truncate">{rawUrl}</span>
                  </a>
                ) : (
                  <span
                    key={rawUrl}
                    className="inline-flex max-w-full items-center gap-1 rounded-kb-menu-item bg-kb-surface px-2 py-0.5 font-mono text-[11px] text-kb-fg-muted shadow-kb-card"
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
                  className="rounded-kb-menu-item bg-kb-surface px-2.5 py-1.5 shadow-kb-card"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    {entry.url ? (
                      <a
                        href={entry.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        referrerPolicy="no-referrer"
                        className="min-w-0 truncate font-medium text-kb-primary hover:underline"
                      >
                        {entry.title}
                      </a>
                    ) : (
                      <span className="min-w-0 truncate font-medium text-kb-fg">{entry.title}</span>
                    )}
                    {entry.domain && <span className="shrink-0 text-[11px] text-kb-fg-faint">{entry.domain}</span>}
                  </div>
                  {entry.snippet && (
                    <p className="m-0 mt-0.5 line-clamp-2 leading-5 text-kb-fg-muted">{entry.snippet}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
          {parsed.excerpt && (
            <p className="m-0 max-h-48 overflow-auto whitespace-pre-wrap break-words leading-5 text-kb-fg-muted">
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

export function ExecutionItemView({
  item,
  api,
  label,
  visible = true,
  showHistoryMetadata = false,
  sandboxExitCode,
  onOpenWorkspaceFile,
}: {
  item: ExecutionItem;
  api?: ExecutionApi | undefined;
  label: string;
  visible?: boolean;
  showHistoryMetadata?: boolean;
  sandboxExitCode?: number | null | undefined;
  onOpenWorkspaceFile?: ((filePath: string) => void) | undefined;
}) {
  const failed = item.kind === 'tool' && isExecutionFailure(item.status);
  const failureRevision = failed ? item.revision : 0;
  const [choice, setChoice] = useState<{ failureRevision: number; open: boolean }>();
  const open = choice?.failureRevision === failureRevision ? choice.open : failed;
  function setOpen(value: boolean) {
    setChoice({ failureRevision, open: value });
  }
  const [loaded, setLoaded] = useState<{
    taskId: string;
    id: string;
    revision: number;
    value: BackendComponents['schemas']['AgentExecutionItemDetail'];
  }>();
  const detail =
    loaded?.taskId === item.taskId && loaded.id === item.id && loaded.revision === item.revision
      ? loaded.value
      : undefined;
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!open || !visible || !api?.executionItem || detail) return;
    const abort = new AbortController();
    setError(false);
    void api
      .executionItem(item.taskId, item.id, abort.signal)
      .then(value => {
        if (!abort.signal.aborted) setLoaded({ taskId: item.taskId, id: item.id, revision: item.revision, value });
      })
      .catch(() => {
        if (!abort.signal.aborted) setError(true);
      });
    return () => abort.abort();
  }, [open, visible, api, item.taskId, item.id, item.revision, retry]);

  if (item.kind === 'message') {
    const body = open && detail ? detail.output : item.preview;
    return (
      <div data-slot="execution-note" className="space-y-1 border-s border-border ps-3 text-muted-foreground">
        <InterimMarkdown text={body} />
        {item.preview.length >= 500 && (
          <Button size="sm" variant="ghost" className="h-6 px-1.5 text-xs" onClick={() => setOpen(!open)}>
            {open ? '收起' : '展开说明'}
          </Button>
        )}
        {error && (
          <Button size="sm" variant="ghost" className="h-6 px-1.5 text-xs" onClick={() => setRetry(value => value + 1)}>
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
        className="group/compaction overflow-hidden rounded-lg border border-dashed border-kb-line/80 bg-kb-subtle/35 text-xs text-kb-fg-muted"
      >
        <CollapsibleTrigger
          type="button"
          data-slot="execution-compaction-trigger"
          className="flex w-full cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left text-xs text-kb-fg-muted outline-none transition-colors hover:bg-kb-subtle/70 hover:text-kb-fg focus-visible:ring-2 focus-visible:ring-kb-ring focus-visible:ring-inset"
        >
          {isRunning ? (
            <Spinner size="sm" className="shrink-0" label="正在压缩上下文" />
          ) : (
            <Minimize2 aria-hidden className="size-3.5! shrink-0 text-kb-fg-faint" />
          )}
          <span className="shrink-0 font-medium text-kb-fg-muted">
            {isRunning ? '正在自动压缩较早上下文' : '已自动压缩较早上下文'}
          </span>
          {metricPreview && <span className="min-w-0 truncate text-kb-fg-faint">· {metricPreview}</span>}
          <ChevronDown
            aria-hidden
            className="ms-auto size-3.5! shrink-0 text-kb-fg-faint transition-transform duration-200 group-data-[state=open]/compaction:rotate-180"
          />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="space-y-2 border-t border-dashed border-kb-line/70 bg-kb-surface/60 px-3 py-2.5">
            {error ? (
              <div role="alert" className="flex items-center gap-2 text-xs text-kb-fg-muted">
                摘要暂时无法加载。
                <Button size="sm" variant="ghost" onClick={() => setRetry(value => value + 1)}>
                  重试
                </Button>
              </div>
            ) : !detail ? (
              api?.executionItem ? (
                <div role="status" className="space-y-1.5 text-xs text-kb-fg-muted">
                  <Skeleton className="h-3 w-44" />
                  <p className="m-0 flex items-center gap-1.5">
                    <Spinner />
                    正在读取压缩摘要…
                  </p>
                </div>
              ) : item.outputPreview.trim() ? (
                <InterimMarkdown text={item.outputPreview} />
              ) : (
                <p className="m-0 text-xs text-kb-fg-faint">详情暂不可用</p>
              )
            ) : summaryText ? (
              <InterimMarkdown text={summaryText} />
            ) : (
              <p className="m-0 text-xs text-kb-fg-faint">未记录压缩摘要。</p>
            )}
            {detail?.outputTruncated && <p className="m-0 text-[11px] text-kb-fg-faint">摘要较长，显示部分内容。</p>}
            {showHistoryMetadata && Number.isFinite(startedAt.getTime()) && (
              <time dateTime={item.startedAt} className="block text-[11px] text-kb-fg-faint">
                {startedAt.toLocaleString('zh-CN', { hour12: false })}
              </time>
            )}
          </div>
        </CollapsibleContent>
      </Collapsible>
    );
  }

  const isRunning = item.status === 'running';
  const { category: iconCategory, Icon: SemanticIcon } = resolveToolIcon(item.name);
  const preview = !detail?.input && cleanPreview(item.preview);
  const resultPreview = !detail?.output && cleanPreview(item.outputPreview);
  const file = extractWorkspaceFilePreview(item.name, item.preview);
  const exitCode = item.name === 'execute' ? (sandboxExitCode ?? extractInlineExitCode(item.outputPreview)) : null;
  const startedAt = new Date(item.startedAt);
  const parsed = detail ? parseExecutionDetail(item.name, detail.input, detail.output, item.preview) : null;
  const detailLabel =
    parsed?.kind === 'terminal'
      ? '终端输出'
      : parsed?.kind === 'file'
        ? '文件详情'
        : parsed?.kind === 'search'
          ? '搜索结果'
          : '诊断详情';
  const statusLabel = executionStatusLabels[item.status] || '已返回';
  const description = label === item.name ? statusLabel : label + ' · ' + statusLabel;
  const specificStatus = !['running', 'completed', 'failed'].includes(item.status);
  const fileAction = !!file && !!onOpenWorkspaceFile;

  return (
    <Tool
      name={item.name}
      description={description}
      icon={<SemanticIcon aria-hidden data-tool-icon={iconCategory} />}
      open={open}
      onOpenChange={setOpen}
      status={failed ? 'error' : isRunning ? 'running' : item.status === 'completed' ? 'success' : 'pending'}
      duration={item.durationMillis > 0 ? item.durationMillis / 1000 : undefined}
      input={detail?.input ? formatRawJson(detail.input) : undefined}
      output={detail?.output ? formatRawJson(detail.output) : undefined}
    >
      {(preview || resultPreview) && (
        <div className="grid gap-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">
          {preview && <p>调用摘要 · {preview}</p>}
          {resultPreview && <p className={failed ? 'text-destructive' : undefined}>返回摘要 · {resultPreview}</p>}
        </div>
      )}
      {error ? (
        <div role="alert" className="flex items-center gap-2 text-xs text-muted-foreground">
          详情暂时无法加载。
          <Button size="sm" variant="ghost" onClick={() => setRetry(value => value + 1)}>
            重试
          </Button>
        </div>
      ) : !detail ? (
        <div role="status" className="space-y-1.5 text-xs text-muted-foreground">
          {api?.executionItem ? (
            <>
              <Skeleton className="h-3 w-44" />
              <p className="flex items-center gap-1.5">
                <Spinner />
                正在读取详情…
              </p>
            </>
          ) : (
            '详情暂不可用'
          )}
        </div>
      ) : !detail.input && !detail.output ? (
        <p className="text-xs text-muted-foreground">{isRunning ? '尚未返回结果…' : '未记录参数或文本返回。'}</p>
      ) : null}
      {detail?.inputTruncated && <p className="text-xs text-muted-foreground">输入较长，显示部分内容。</p>}
      {detail?.outputTruncated && <p className="text-xs text-muted-foreground">返回较长，显示部分内容。</p>}
      {parsed && (parsed.kind !== 'generic' || parsed.diagnostics.length > 0) && (
        <details className="group/detail text-xs text-muted-foreground">
          <summary className="w-fit cursor-pointer rounded-sm focus-visible:ring-2 focus-visible:ring-ring">
            {detailLabel}
          </summary>
          <div className="pt-2">
            <SemanticDetailBody parsed={parsed} item={item} failed={failed} onOpenWorkspaceFile={onOpenWorkspaceFile} />
          </div>
        </details>
      )}
      {(showHistoryMetadata || specificStatus || item.errorCode || exitCode != null || item.retryOf || fileAction) && (
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {(specificStatus || showHistoryMetadata) && <span>{description}</span>}
          {showHistoryMetadata && Number.isFinite(startedAt.getTime()) && (
            <time dateTime={item.startedAt}>{startedAt.toLocaleString('zh-CN', { hour12: false })}</time>
          )}
          {item.errorCode && <code className="break-all">{item.errorCode}</code>}
          {exitCode != null && <code data-slot="command-exit-badge">exit {exitCode}</code>}
          {item.retryOf && <span>再次执行 · 前次调用 {item.retryOf}</span>}
          {file && onOpenWorkspaceFile && (
            <Button
              size="sm"
              variant="ghost"
              className="h-auto max-w-full break-all"
              onClick={() => onOpenWorkspaceFile(file.filePath)}
            >
              查看文件 {file.filePath}
            </Button>
          )}
        </div>
      )}
    </Tool>
  );
}
