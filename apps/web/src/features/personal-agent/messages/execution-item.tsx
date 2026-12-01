import type { BackendComponents } from '@dontskb/api-client';
import { Badge } from '@dontskb/ui/kit/badge';
import { Button } from '@dontskb/ui/kit/button';
import { ChainOfThoughtStep, type ChainOfThoughtStepStatus } from '@dontskb/ui/kit/chain-of-thought';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { ArrowUpRight, ChevronRight, Code, FileCode2, Globe, LoaderCircle, Search, Terminal } from 'lucide-react';
import { useEffect, useState } from 'react';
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

const states: Record<ExecutionItem['status'], string> = {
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
    const exitTone: 'success' | 'danger' | 'primary' | 'neutral' =
      parsed.exitCode === 0
        ? 'success'
        : parsed.exitCode !== null && parsed.exitCode !== 0
          ? 'danger'
          : item.status === 'running'
            ? 'primary'
            : failed
              ? 'danger'
              : item.status === 'completed'
                ? 'success'
                : 'neutral';
    const exitLabel =
      parsed.exitCode !== null
        ? `exit ${parsed.exitCode}`
        : item.status === 'running'
          ? '运行中'
          : failed
            ? states[item.status] || '失败'
            : item.status === 'completed'
              ? '已完成'
              : states[item.status] || '待核实';
    return (
      <div className="space-y-2">
        <div
          data-detail-view="terminal"
          className="overflow-hidden rounded-kb-control bg-kb-code-bg text-kb-code-fg shadow-kb-card"
        >
          <div className="flex flex-wrap items-center gap-2 border-b border-white/10 bg-kb-code-head px-2.5 py-1.5 font-mono text-[11.5px]">
            <Terminal aria-hidden className="size-3! shrink-0 text-kb-code-muted" />
            <code className="min-w-0 flex-1 break-all text-kb-code-fg">$ {parsed.command || '(未记录命令)'}</code>
            <Badge tone={exitTone}>{exitLabel}</Badge>
          </div>
          <div className="px-3 py-2 font-mono text-[11.5px] leading-5">
            {parsed.stdout && (
              <pre className="m-0 max-h-56 overflow-auto whitespace-pre-wrap break-words text-kb-code-fg">
                {parsed.stdout}
              </pre>
            )}
            {parsed.stderr && (
              <pre
                className={`m-0 max-h-44 overflow-auto whitespace-pre-wrap break-words text-kb-danger ${
                  parsed.stdout ? 'mt-1.5 border-t border-white/10 pt-1.5' : ''
                }`}
              >
                {parsed.stderr}
              </pre>
            )}
            {!parsed.stdout && !parsed.stderr && (
              <p className="m-0 font-kb-ui text-xs text-kb-code-muted">
                {item.status === 'running' ? '命令运行中，尚未产生输出…' : '命令已结束，无标准输出。'}
              </p>
            )}
          </div>
        </div>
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

  // Generic human-readable view
  const hasContent =
    parsed.inputFields.length > 0 ||
    Boolean(parsed.inputText) ||
    Boolean(parsed.outputSummary) ||
    Boolean(parsed.outputText) ||
    parsed.diagnostics.length > 0;

  return (
    <div data-detail-view="generic" className="space-y-2 text-xs">
      {parsed.inputFields.length > 0 && (
        <dl className="m-0 grid gap-1 rounded-kb-control bg-kb-subtle/60 px-2.5 py-2">
          {parsed.inputFields.map(field => (
            <div key={field.key} className="flex items-baseline gap-2 leading-5">
              <dt className="shrink-0 font-mono text-[11px] text-kb-fg-faint">{field.key}</dt>
              <dd className="m-0 min-w-0 break-words text-kb-fg">{field.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {parsed.inputText && (
        <pre className="m-0 max-h-44 overflow-auto whitespace-pre-wrap break-words rounded-kb-control bg-kb-subtle/60 px-2.5 py-2 font-mono text-[11.5px] leading-5 text-kb-fg">
          {parsed.inputText}
        </pre>
      )}
      {(parsed.outputSummary || parsed.outputText) && (
        <pre className="m-0 max-h-52 overflow-auto whitespace-pre-wrap break-words rounded-kb-control bg-kb-subtle/60 px-2.5 py-2 font-kb-ui text-xs leading-5 text-kb-fg-muted">
          {parsed.outputSummary || parsed.outputText}
        </pre>
      )}
      <DiagnosticsBlock entries={parsed.diagnostics} />
      {!hasContent && (
        <p className="m-0 text-kb-fg-faint">
          {item.status === 'running' ? '尚未返回结果…' : '暂无摘要文本，可展开下方原始参数与返回查看。'}
        </p>
      )}
    </div>
  );
}

export function ExecutionItemView({
  item,
  api,
  label,
  visible = true,
  isLast,
  sandboxExitCode,
  onOpenWorkspaceFile,
}: {
  item: ExecutionItem;
  api?: ExecutionApi | undefined;
  label: string;
  visible?: boolean;
  isLast?: boolean | undefined;
  sandboxExitCode?: number | null | undefined;
  onOpenWorkspaceFile?: ((filePath: string) => void) | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [showRaw, setShowRaw] = useState(false);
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
    setShowRaw(false);
  }, [item.taskId, item.id, item.revision]);

  useEffect(() => {
    if (!open || !visible || !api?.executionItem) return;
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
      <ChainOfThoughtStep
        variant="note"
        isLast={isLast}
        label={
          <div className="space-y-1">
            <InterimMarkdown text={body} />
            {item.preview.length >= 500 && (
              <Button size="sm" variant="ghost" className="h-6 px-1.5 text-xs" onClick={() => setOpen(!open)}>
                {open ? '收起' : '展开说明'}
              </Button>
            )}
            {error && (
              <Button
                size="sm"
                variant="ghost"
                className="h-6 px-1.5 text-xs"
                onClick={() => setRetry(value => value + 1)}
              >
                重新加载说明
              </Button>
            )}
          </div>
        }
      />
    );
  }

  const failed = ['failed', 'needs_correction', 'unknown', 'rejected'].includes(item.status);
  const isRunning = item.status === 'running';
  const stepStatus: ChainOfThoughtStepStatus = failed
    ? 'error'
    : isRunning
      ? 'active'
      : item.status === 'completed'
        ? 'complete'
        : 'pending';

  const { category: iconCategory, Icon: SemanticIcon } = resolveToolIcon(item.name);
  const stepIcon = isRunning ? (
    <LoaderCircle aria-hidden data-tool-icon={iconCategory} className="motion-safe:animate-spin" />
  ) : (
    <SemanticIcon aria-hidden data-tool-icon={iconCategory} />
  );

  const preview = cleanPreview(item.preview);
  const filePreview = extractWorkspaceFilePreview(item.name, item.preview);
  const failurePreview = failed && !open ? cleanPreview(item.outputPreview) : '';

  const filePillButton =
    filePreview && onOpenWorkspaceFile ? (
      <button
        type="button"
        data-workspace-file-pill={filePreview.filePath}
        title={`查看文件 ${filePreview.filePath}`}
        aria-label={`查看文件 ${filePreview.filePath}`}
        onClick={event => {
          event.stopPropagation();
          onOpenWorkspaceFile(filePreview.filePath);
        }}
        className="inline-flex max-w-[260px] cursor-pointer items-center gap-1 rounded-kb-menu-item border-0 bg-kb-subtle px-1.5 py-0.5 font-mono text-[11.5px] leading-4 text-kb-fg transition-colors duration-(--kb-dur-fast) hover:bg-kb-hover hover:text-kb-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-ring pointer-coarse:min-h-8"
      >
        <span className="min-w-0 truncate">{filePreview.filePath}</span>
        <ArrowUpRight aria-hidden className="size-3! shrink-0 text-kb-fg-faint" />
      </button>
    ) : undefined;

  const isExecute = item.name === 'execute';
  const inlineExitCode = isExecute
    ? (sandboxExitCode ??
      extractInlineExitCode(item.outputPreview) ??
      (item.status === 'completed' && !failed ? 0 : null))
    : null;

  const descriptionNode = filePreview ? (
    onOpenWorkspaceFile ? (
      filePreview.extraText
    ) : (
      <span className="inline-flex min-w-0 max-w-full items-center gap-1.5">
        <code
          data-workspace-file-pill={filePreview.filePath}
          className="inline-flex max-w-[260px] truncate rounded-kb-menu-item bg-kb-subtle px-1.5 py-0.5 font-mono text-[11.5px] leading-4 text-kb-fg-muted"
        >
          {filePreview.filePath}
        </code>
        {filePreview.extraText ? <span className="min-w-0 truncate">{filePreview.extraText}</span> : null}
      </span>
    )
  ) : isExecute && preview && !failed ? (
    <code className="min-w-0 truncate text-xs text-kb-fg-muted">{preview}</code>
  ) : isExecute && preview ? (
    <span className="inline-flex min-w-0 max-w-full items-center gap-1.5">
      <code
        data-slot="command-pill"
        className="inline-flex max-w-[280px] truncate rounded-kb-menu-item bg-kb-code-bg px-2 py-0.5 font-mono text-[11px] leading-4 text-kb-code-fg"
      >
        $ {preview.replace(/^\$\s*/, '')}
      </code>
      {inlineExitCode !== null && (
        <span
          data-slot="command-exit-badge"
          className={`inline-flex shrink-0 items-center rounded-kb-menu-item px-1.5 py-0.5 font-mono text-[10.5px] font-medium leading-4 tabular-nums ${
            inlineExitCode === 0 ? 'bg-kb-success-tint text-kb-success' : 'bg-kb-danger-tint text-kb-danger'
          }`}
        >
          exit {inlineExitCode}
        </span>
      )}
    </span>
  ) : (
    preview || undefined
  );

  const metaNode =
    item.status === 'completed'
      ? item.durationMillis > 0 && (
          <span className="text-[11px] tabular-nums text-kb-fg-faint">{(item.durationMillis / 1000).toFixed(1)}s</span>
        )
      : states[item.status] && (
          <span className={`text-xs ${failed ? 'text-kb-warning' : 'text-kb-fg-muted'}`}>{states[item.status]}</span>
        );

  const parsed = detail ? parseExecutionDetail(item.name, detail.input, detail.output, item.preview) : null;

  return (
    <ChainOfThoughtStep
      icon={stepIcon}
      status={stepStatus}
      isLast={isLast}
      label={label}
      pill={filePillButton}
      description={descriptionNode}
      caption={failurePreview ? <span className="text-kb-warning">{failurePreview}</span> : undefined}
      meta={metaNode}
      open={open}
      onOpenChange={setOpen}
    >
      <div className="min-w-0 space-y-2 text-xs">
        {error ? (
          <div role="alert" className="flex items-center gap-2 text-xs text-kb-fg-muted">
            <span>详情暂时无法加载。</span>
            <Button size="sm" variant="ghost" onClick={() => setRetry(value => value + 1)}>
              重试
            </Button>
          </div>
        ) : !detail || !parsed ? (
          <div role="status" className="space-y-1.5 py-0.5 text-xs text-kb-fg-faint">
            {api?.executionItem ? (
              <>
                <Skeleton className="h-3 w-44" />
                <p className="m-0 flex items-center gap-1.5 text-[11px] text-kb-fg-faint">
                  <LoaderCircle aria-hidden className="size-3! animate-spin motion-reduce:animate-none" />
                  正在读取详情…
                </p>
              </>
            ) : (
              '详情暂不可用'
            )}
          </div>
        ) : (
          <>
            <SemanticDetailBody parsed={parsed} item={item} failed={failed} onOpenWorkspaceFile={onOpenWorkspaceFile} />
            {detail.inputTruncated && <p className="m-0 text-kb-fg-faint">输入较长，显示部分内容。</p>}
            {detail.outputTruncated && <p className="m-0 text-kb-fg-faint">返回较长，显示部分内容。</p>}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5">
              <button
                type="button"
                aria-expanded={showRaw}
                onClick={() => setShowRaw(value => !value)}
                className="inline-flex cursor-pointer items-center gap-1 rounded border-0 bg-transparent px-1 py-0.5 text-[11px] text-kb-fg-faint transition-colors hover:bg-kb-subtle hover:text-kb-fg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-ring pointer-coarse:min-h-9"
              >
                <Code aria-hidden className="size-3!" />
                <span>原始参数与返回</span>
                <ChevronRight
                  aria-hidden
                  className={`size-3! transition-transform duration-150 motion-reduce:transition-none ${
                    showRaw ? 'rotate-90' : ''
                  }`}
                />
              </button>
              {item.retryOf && <span className="text-[11px] text-kb-fg-faint">再次执行 · 前次调用 {item.retryOf}</span>}
            </div>
            {showRaw && (
              <div
                data-slot="execution-raw-detail"
                className="space-y-2 rounded-kb-control border border-kb-line bg-kb-surface p-2.5"
              >
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-kb-fg-faint">
                  <code className="break-all font-mono">{item.name}</code>
                  {item.durationMillis > 0 && <span>{(item.durationMillis / 1000).toFixed(1)} 秒</span>}
                  {item.errorCode && <code className="break-all font-mono text-kb-warning">{item.errorCode}</code>}
                </div>
                <div>
                  <h4 className="m-0 mb-1 text-[11px] font-medium text-kb-fg">输入</h4>
                  <pre className="m-0 max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-kb-control border border-kb-line/70 bg-kb-sidebar px-2.5 py-2 font-mono text-[11.5px] leading-5 text-kb-fg-muted">
                    {formatRawJson(detail.input) || '无参数'}
                  </pre>
                </div>
                <div>
                  <h4 className="m-0 mb-1 text-[11px] font-medium text-kb-fg">{failed ? '返回与诊断' : '返回'}</h4>
                  <pre className="m-0 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-kb-control border border-kb-line/70 bg-kb-sidebar px-2.5 py-2 font-mono text-[11.5px] leading-5 text-kb-fg-muted">
                    {formatRawJson(detail.output) || (item.status === 'running' ? '尚未返回' : '没有文本返回')}
                  </pre>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </ChainOfThoughtStep>
  );
}
