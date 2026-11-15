import type { BackendComponents } from '@dontskb/api-client';
import { Button } from '@dontskb/ui/kit/button';
import { Check, ChevronRight, Circle, LoaderCircle, TriangleExclamationPoint } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { PersonalAgentApi } from '../personal-agent-api';

export type ExecutionItem = BackendComponents['schemas']['AgentExecutionItem'];
export type ExecutionApi = Pick<PersonalAgentApi, 'executionItems' | 'executionItem'> &
  Partial<Pick<PersonalAgentApi, 'messagePage'>>;
const states: Record<ExecutionItem['status'], string> = {
  running: '执行中',
  waiting_confirmation: '待确认',
  completed: '已返回',
  failed: '失败',
  needs_correction: '需修正',
  rejected: '已拒绝',
  interrupted: '已中断',
  unknown: '结果待核实',
  final_candidate: '',
};
function formatted(text: string) {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}
function short(text: string) {
  try {
    const value = JSON.parse(text);
    return value.query ?? value.title ?? value.path ?? value.command ?? value.diagnostics?.[0]?.message ?? text;
  } catch {
    return text;
  }
}
export function ExecutionItemView({
  item,
  api,
  label,
  visible = true,
}: {
  item: ExecutionItem;
  api?: ExecutionApi | undefined;
  label: string;
  visible?: boolean;
}) {
  const [open, setOpen] = useState(false);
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
  if (item.kind === 'message')
    return (
      <div className="my-3 text-sm leading-6 text-kb-fg-muted">
        <p className="m-0 whitespace-pre-wrap break-words">{open && detail ? detail.output : item.preview}</p>
        {item.preview.length >= 500 && (
          <Button size="sm" variant="ghost" onClick={() => setOpen(!open)}>
            {open ? '收起' : '展开说明'}
          </Button>
        )}
        {error && (
          <Button size="sm" variant="ghost" onClick={() => setRetry(value => value + 1)}>
            重新加载说明
          </Button>
        )}
      </div>
    );
  const failed = ['failed', 'needs_correction', 'unknown', 'rejected'].includes(item.status);
  const Icon = failed ? TriangleExclamationPoint : item.status === 'completed' ? Check : Circle;
  return (
    <details open={open} onToggle={event => setOpen(event.currentTarget.open)} className="group/item my-1 min-w-0">
      <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 py-1 hover:text-kb-fg pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
        <Icon aria-hidden className={`size-3.5 shrink-0 ${failed ? 'text-kb-warning' : 'text-kb-fg-muted'}`} />
        <span className="min-w-0 flex-1">
          <span className="text-kb-fg">{label}</span>
          {item.preview && (
            <span className="ml-2 line-clamp-1 text-xs text-kb-fg-muted">{String(short(item.preview))}</span>
          )}
          {failed && item.outputPreview && !open && (
            <span className="block text-xs leading-5 text-kb-warning">{String(short(item.outputPreview))}</span>
          )}
        </span>
        <span className="shrink-0 text-xs">{states[item.status]}</span>
        <ChevronRight
          aria-hidden
          className="size-3.5 shrink-0 transition-transform group-open/item:rotate-90 motion-reduce:transition-none"
        />
      </summary>
      <div className="mb-3 ml-1.5 min-w-0 border-l border-kb-line py-1 pl-4 text-xs">
        <div className="mb-3 flex flex-wrap gap-x-3 gap-y-1 text-kb-fg-muted">
          <code className="break-all">{item.name}</code>
          {item.durationMillis > 0 && <span>{(item.durationMillis / 1000).toFixed(1)} 秒</span>}
          {item.retryOf && <span>再次执行 · 前次调用 {item.retryOf}</span>}
        </div>
        {error ? (
          <div role="alert">
            详情暂时无法加载。
            <Button size="sm" variant="ghost" onClick={() => setRetry(value => value + 1)}>
              重试
            </Button>
          </div>
        ) : !detail ? (
          <p role="status" className="flex items-center gap-2">
            {api?.executionItem ? (
              <>
                <LoaderCircle aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />
                正在读取详情…
              </>
            ) : (
              '详情暂不可用'
            )}
          </p>
        ) : (
          <>
            <h4 className="mb-1 mt-2 font-medium text-kb-fg">输入</h4>
            <pre className="m-0 max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-kb-control bg-kb-subtle px-3 py-2 font-mono text-[12px] leading-5">
              {formatted(detail.input) || '无参数'}
            </pre>
            {detail.inputTruncated && <p className="my-1 text-kb-fg-muted">输入较长，显示部分内容。</p>}
            <h4 className="mb-1 mt-3 font-medium text-kb-fg">{failed ? '返回与诊断' : '返回'}</h4>
            <pre className="m-0 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-kb-control bg-kb-subtle px-3 py-2 font-mono text-[12px] leading-5">
              {formatted(detail.output) || (item.status === 'running' ? '尚未返回' : '没有文本返回')}
            </pre>
            {detail.outputTruncated && <p className="my-1 text-kb-fg-muted">返回较长，显示部分内容。</p>}
            {item.errorCode && (
              <details className="mt-2">
                <summary className="min-h-9 cursor-pointer content-center text-kb-fg-muted">技术详情</summary>
                <code className="break-all">{item.errorCode}</code>
              </details>
            )}
          </>
        )}
      </div>
    </details>
  );
}
