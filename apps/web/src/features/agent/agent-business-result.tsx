import { AgentToolResult } from '@dontskb/ui/agent-tool-result';
import { useState } from 'react';
import { parseMetadataSuggestion, type MetadataSuggestion } from '../blog/blog-metadata';
import { AgentMarkdown } from './agent-markdown';
import type { AgentMessageView } from './agent-view-model';
import type { AgentSnapshot } from './agent-types';

export type ConversationPurpose = NonNullable<AgentSnapshot['conversation']['purpose']>;
export const purposeLabels: Record<ConversationPurpose, string> = {
  chat: '对话',
  blog_metadata: '博客发布信息',
  capture_enrichment: '收集整理',
};

function metadata(text: string): MetadataSuggestion | undefined {
  try {
    return parseMetadataSuggestion(text);
  } catch {
    return undefined;
  }
}

export function businessResultCopy(purpose: ConversationPurpose, text: string): string | undefined {
  if (purpose === 'chat') return text;
  if (purpose !== 'blog_metadata') return undefined;
  const result = metadata(text);
  return result
    ? `标题：${result.title}\n\n摘要：${result.summary}\n\n网址路径：${result.slug}\n\n标签：${result.tags.map(tag => tag.name).join('、')}`
    : undefined;
}

export function AgentRawResult({
  request,
  text,
  status = 'success',
}: {
  request?: string | undefined;
  text: string;
  status?: 'success' | 'error' | 'cancelled' | 'interrupted';
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-4 text-xs text-muted">
      <AgentToolResult
        tool="诊断详情"
        title="原始请求与响应"
        status={status}
        open={open}
        onOpenChange={setOpen}
        collapseOnComplete={false}
        maxHeight={null}
      >
        {open ? (
          <div className="space-y-3">
            {request ? <pre className="m-0 whitespace-pre-wrap break-words">{request}</pre> : null}
            <pre className="m-0 whitespace-pre-wrap break-words">{text || '暂无响应内容'}</pre>
          </div>
        ) : null}
      </AgentToolResult>
    </div>
  );
}

export function AgentBusinessResult({
  purpose,
  text,
  state,
  status,
  taskStatus,
  superseded = false,
  request,
}: {
  purpose: ConversationPurpose;
  text: string;
  state: AgentMessageView['state'];
  status?: AgentSnapshot['runs'][number]['status'] | undefined;
  taskStatus?: AgentSnapshot['tasks'][number]['status'] | undefined;
  superseded?: boolean;
  request?: string | undefined;
}) {
  if (purpose === 'chat') return <AgentMarkdown text={text} />;
  const completed =
    !superseded && state === 'final' && status === 'completed' && (!taskStatus || taskStatus === 'completed');
  const pending = !superseded && (status === 'running' || status === 'queued' || (!status && state !== 'final'));
  const result = completed && purpose === 'blog_metadata' ? metadata(text) : undefined;
  return (
    <section className="agent-business-result min-w-0 space-y-4" aria-label={purposeLabels[purpose]}>
      {pending ? (
        <p role="status" className="text-muted">
          {purpose === 'blog_metadata' ? '正在整理发布信息…' : '正在整理收集内容…'}
        </p>
      ) : !completed ? (
        <p className="text-muted">
          {superseded
            ? '已有后续运行，请查看最新结果。'
            : status === 'cancelled'
              ? '任务已取消，现有内容已保留。'
              : taskStatus === 'blocked' && purpose === 'blog_metadata'
                ? '任务尚未通过验收，请回到发布窗口检查或重新整理。'
                : '任务尚未完成，现有内容已保留。'}
        </p>
      ) : purpose === 'capture_enrichment' ? (
        <p className="text-muted">执行已结束，整理结果以任务材料为准。请在收集箱查看或采用。</p>
      ) : result ? (
        <>
          <h3 className="m-0 text-base font-semibold">发布信息建议</h3>
          <dl className="m-0 space-y-4">
            <div>
              <dt className="mb-1 text-xs text-muted">公开标题</dt>
              <dd className="m-0 font-medium">{result.title}</dd>
            </div>
            <div>
              <dt className="mb-1 text-xs text-muted">摘要</dt>
              <dd className="m-0 leading-7">{result.summary || '未提供摘要'}</dd>
            </div>
            <div>
              <dt className="mb-1 text-xs text-muted">网址路径建议</dt>
              <dd className="m-0 break-all text-sm">{result.slug || '由发布窗口自动生成'}</dd>
            </div>
            <div>
              <dt className="mb-2 text-xs text-muted">标签建议</dt>
              <dd className="m-0 flex flex-wrap gap-2">
                {result.tags.length
                  ? result.tags.map(tag => (
                      <span key={tag.slug} className="rounded-md bg-panel px-2 py-1 text-xs">
                        {tag.name}
                      </span>
                    ))
                  : '未提供标签'}
              </dd>
            </div>
          </dl>
          <p className="text-xs leading-6 text-muted">
            这是建议结果。实际填写内容以发布窗口为准，你编辑过的字段会保留；发布仍需在发布窗口确认。
          </p>
        </>
      ) : (
        <p role="alert" className="text-danger">
          发布信息未能解析，请回到发布窗口重新整理。现有内容已保留。
        </p>
      )}
      {!pending ? (
        <AgentRawResult
          request={request}
          text={text}
          status={
            status === 'cancelled'
              ? 'cancelled'
              : status === 'failed' || taskStatus === 'blocked' || (completed && purpose === 'blog_metadata' && !result)
                ? 'error'
                : completed
                  ? 'success'
                  : 'interrupted'
          }
        />
      ) : null}
    </section>
  );
}
