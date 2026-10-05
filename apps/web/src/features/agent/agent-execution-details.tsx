import type { components } from '@dontskb/api-client';
import { Button } from '../../ui/button';
import { executionSteps } from './agent-execution-steps';
import { AgentStepSummary } from './agent-step-summary';
import { safeAgentUrl } from './agent-stream';
import type { AgentEvent } from './agent-types';

const names: Record<string, string> = {
  cite_document_block: '核对内容引用',
  read_document_relations: '查看文章关联',
  read_proposal: '阅读修改提案',
  search_knowledge: '搜索知识库',
  read_attached_context: '读取附加上下文',
  read_document: '读取文章',
  read_tree: '读取页面目录',
  read_change_receipts: '查看写入回执',
  read_trash: '查看回收站',
  prepare_change: '生成内容提案',
  prepare_page_operation: '生成页面操作提案',
  web_search: '搜索网页',
  read_web_page: '读取网页',
};
const statuses: Record<string, string> = {
  running: '正在执行',
  completed: '已完成',
  failed: '失败',
  started: '已开始',
  success: '已完成',
  cancelled: '已停止',
};
const decisions: Record<string, string> = {
  confirm: '确认',
  reject: '拒绝',
  started: '处理中',
  applied: '已应用',
  rejected: '已拒绝',
  conflict: '版本冲突',
  expired: '已过期',
  failed: '失败',
  completed: '已完成',
  success: '已完成',
};
const runErrors: Record<string, string> = {
  agent_run_failed: '运行失败，请检查模型连接后继续。',
  worker_interrupted: '服务中断，请确认后继续运行。',
  persistence_failed: '运行记录保存失败，请稍后重试。',
  timeout: '运行超时，请缩小请求范围后重试。',
  cancelled: '运行已停止。',
  context_budget_exceeded: '附加内容超过限制，请减少内容后重试。',
  model_budget_exceeded: '模型调用次数达到限制，请缩小请求范围后重试。',
};
const stepErrors: Record<string, string> = {
  invalid_arguments: '请求不符合工具协议，助手需要修正后重试。',
  not_found: '目标文章、内容块或提案不存在。',
  revision_conflict: '文章版本已变化，助手需要重新读取当前版本。',
  result_too_large: '返回内容超过限制，助手需要缩小读取范围。',
  access_denied: '没有访问权限，操作已停止。',
  tool_failed: '操作未能完成。',
  model_failed: '模型请求失败。',
  content_invalid: '生成的内容未通过校验，助手需要按提示修正。',
  ambiguous_target: '匹配到多个位置，助手需要缩小范围。',
  proposal_state_conflict: '该提案已不能再修改，助手需要停止这次细化。',
  cancelled: '操作已停止。',
};
const failureReasons: Record<string, string> = {
  block_not_found: '指定的内容块不存在，需要重新读取大纲。',
  no_match: '没有找到要替换的原文。',
  spans_formatted_runs: '要替换的文字跨越了不同格式的片段，需要整块替换。',
  nested_block: '要替换的文字位于嵌套的内容块中。',
  block_id_immutable: '内容块 ID 不可修改。',
  empty_change: '这些修改与现有内容完全相同。',
  proposal_not_found: '绑定的提案已不存在。',
  page_proposal: '该提案是页面操作，不能用于正文修改。',
  document_mismatch: '该提案属于另一篇文章。',
  settled: '该提案已经结束。',
  expired: '该提案已过期。',
  snapshot_unavailable: '提案快照不可用。',
};
function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}
/** Explains a failed step from the structured failure detail; raw codes and internal payloads are never shown as-is. */
function AgentStepFailure({ code, detail }: { code: string; detail: Record<string, unknown> | null }) {
  const facts: string[] = [];
  if (typeof detail?.editIndex === 'number') facts.push(`第 ${detail.editIndex + 1} 处修改`);
  if (typeof detail?.issueCount === 'number') facts.push(`内容校验问题 ${detail.issueCount} 处`);
  if (typeof detail?.expected === 'number' && typeof detail?.provided === 'number')
    facts.push(`当前版本 ${String(detail.expected)}，请求基于版本 ${String(detail.provided)}`);
  if (typeof detail?.blockId === 'string') facts.push(`内容块：${detail.blockId}`);
  if (typeof detail?.matchCount === 'number') facts.push(`匹配到 ${String(detail.matchCount)} 处`);
  if (typeof detail?.reason === 'string') facts.push(failureReasons[detail.reason] ?? detail.reason);
  const proposal = record(detail?.proposalState);
  const issues = Array.isArray(detail?.issues) ? detail.issues : [];
  const candidates = Array.isArray(detail?.candidates) ? detail.candidates : [];
  return (
    <>
      <p className="my-2 text-danger" role="alert">
        {stepErrors[code] ?? runErrors[code] ?? `此步骤失败：${code}`}
      </p>
      {proposal ? (
        <p className="my-2">
          提案 {String(proposal.proposalId ?? '')} ·{' '}
          {failureReasons[String(proposal.reason ?? '')] ?? '该提案已不能再作为修改基础'}
        </p>
      ) : null}
      {facts.length ? <p className="my-2">{facts.join(' · ')}</p> : null}
      {issues.length ? (
        <ul className="my-2 pl-4">
          {issues.map((raw, index) => {
            const issue = record(raw);
            if (!issue) return null;
            const path = Array.isArray(issue.path) ? issue.path.map(String).join(' / ') : '';
            return (
              <li key={index}>
                {typeof issue.blockId === 'string' ? `${issue.blockId} · ` : ''}
                {String(issue.message ?? issue.code ?? '')}
                {path ? `（路径 ${path}）` : ''}
              </li>
            );
          })}
        </ul>
      ) : null}
      {candidates.length ? (
        <ul className="my-2 pl-4">
          {candidates.map((raw, index) => {
            const candidate = record(raw);
            return candidate ? (
              <li key={index}>
                {String(candidate.blockId ?? '')} · {String(candidate.type ?? '')}
              </li>
            ) : null;
          })}
        </ul>
      ) : null}
      {typeof detail?.excerpt === 'string' && detail.excerpt ? (
        <p className="my-2 max-h-32 overflow-auto whitespace-pre-wrap text-subtle">{detail.excerpt}</p>
      ) : null}
    </>
  );
}
export function AgentExecutionDetails({
  run,
  events,
  onOpenDocument,
}: {
  run: components['schemas']['AgentRunDto'];
  events: AgentEvent[];
  onOpenDocument?: ((id: string) => void) | undefined;
}) {
  const steps = executionSteps(run, events);
  const failedSteps = steps.filter(step => step.status === 'failed').length;
  const turns = [...new Set(steps.map(step => (typeof step.turnIndex === 'number' ? step.turnIndex : null)))];
  const approvalByTrace = new Map<string, Record<string, unknown>>();
  events
    .filter(
      event => event.runId === run.id && event.type.startsWith('proposal') && typeof event.payload.traceId === 'string',
    )
    .sort((a, b) => a.sequence - b.sequence)
    .forEach(event => {
      const traceId = String(event.payload.traceId);
      approvalByTrace.set(traceId, { ...approvalByTrace.get(traceId), ...event.payload });
    });
  const approvals = [...approvalByTrace.values()];
  return (
    <div className="agent-execution-details space-y-3 pt-2 pb-3 text-xs leading-relaxed text-muted [overflow-wrap:anywhere]">
      {failedSteps > 0 ? (
        <p role="status" className="my-2 text-subtle">
          本次有 {failedSteps} 个失败步骤，后续可能已修复；请结合最终答复和提案状态确认结果。
        </p>
      ) : null}
      <div className="rounded-lg bg-panel/60 px-3 py-2">
        <p className="my-1 text-foreground">模型：{run.modelId}</p>
        <p className="my-1">联网能力：{run.networkEnabled ? '可用，由助手按需调用' : '不可用'}</p>
        <p className="my-1">
          模型调用 {steps.filter(step => step.type === 'model_status').length} 次 · Token{' '}
          {run.usage?.totalTokens ?? '未提供'} · 费用估算：未提供
        </p>
      </div>
      {run.errorCode ? (
        <p className="my-2 text-danger" role="alert">
          {runErrors[run.errorCode] ?? run.errorCode}
        </p>
      ) : null}
      {turns.map(turn => (
        <section className="agent-execution-turn border-l-2 border-subtle pl-3" key={turn ?? 'other'}>
          <h4 className="my-2 text-xs font-medium text-foreground">{turn === null ? '其他步骤' : `第 ${turn} 轮`}</h4>
          <ol className="m-0 list-none space-y-1 p-0">
            {steps
              .filter(step => (typeof step.turnIndex === 'number' ? step.turnIndex : null) === turn)
              .map((step, index) => (
                <li key={String(step.spanId ?? index)}>
                  <details>
                    <summary className="cursor-pointer rounded py-2 leading-relaxed [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]">
                      {step.type === 'model_status'
                        ? '模型调用'
                        : (names[String(step.name)] ?? String(step.name ?? '工具调用'))}{' '}
                      · {statuses[String(step.status)] ?? String(step.status ?? '')}
                      {typeof step.durationMs === 'number' ? ` · ${(step.durationMs / 1000).toFixed(1)} 秒` : ''}
                    </summary>
                    <AgentStepSummary title="输入" value={step.inputSummary} />
                    <AgentStepSummary title="结果" value={step.resultSummary} />
                    {!step.inputSummary && !step.resultSummary && step.type !== 'model_status' ? (
                      <p className="my-2">此步骤未记录输入与结果摘要。</p>
                    ) : null}
                    {step.type === 'model_status' ? (
                      <>
                        <p className="my-2">
                          输入 Token：{String(record(step.usage)?.inputTokens ?? '未提供')} · 输出 Token：
                          {String(record(step.usage)?.outputTokens ?? '未提供')} · 缓存命中 Token：
                          {String(record(step.usage)?.cacheReadTokens ?? '未提供')}
                        </p>
                        {typeof step.timeToFirstTokenMs === 'number' ? (
                          <p className="my-2">首字耗时：{(step.timeToFirstTokenMs / 1000).toFixed(2)} 秒</p>
                        ) : null}
                      </>
                    ) : null}
                    {typeof step.retryable === 'boolean' && step.errorCode ? (
                      <p className="my-2">{step.retryable ? '可以重试此操作。' : '需要调整请求后再试。'}</p>
                    ) : null}
                    {typeof step.resultCharacters === 'number' ? (
                      <p className="my-2">返回 {step.resultCharacters} 字符</p>
                    ) : null}
                    {typeof step.modelCallIndex === 'number' ? (
                      <p className="my-2">模型调用序号：{step.modelCallIndex}</p>
                    ) : null}
                    {typeof step.toolCallId === 'string' ? (
                      <p className="my-2">工具调用 ID：{step.toolCallId}</p>
                    ) : null}
                    {typeof step.proposalId === 'string' ? <p className="my-2">提案 ID：{step.proposalId}</p> : null}
                    {typeof step.errorCode === 'string' ? (
                      <AgentStepFailure code={step.errorCode} detail={record(step.failureDetail)} />
                    ) : null}
                    {Array.isArray(step.sources) && step.sources.length ? (
                      <ul className="agent-sources m-0 list-none space-y-3 p-0">
                        {step.sources.map((raw, sourceIndex) => {
                          const source = record(raw);
                          if (!source) return null;
                          const url = typeof source.url === 'string' ? safeAgentUrl(source.url) : '';
                          const documentId =
                            typeof source.documentId === 'string'
                              ? source.documentId
                              : typeof source.id === 'string'
                                ? source.id
                                : '';
                          return (
                            <li key={sourceIndex}>
                              <strong>
                                [{sourceIndex + 1}] {String(source.title ?? '来源')}
                              </strong>
                              {url ? (
                                <a
                                  className="ml-2 text-accent underline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
                                  href={url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  referrerPolicy="no-referrer"
                                >
                                  {url.startsWith('/') ? '知识库来源' : new URL(url).hostname}
                                </a>
                              ) : documentId ? (
                                <Button variant="ghost" onClick={() => onOpenDocument?.(documentId)}>
                                  打开来源文章
                                </Button>
                              ) : null}
                              <p className="my-2">
                                {typeof source.excerpt === 'string'
                                  ? source.excerpt
                                  : typeof source.content === 'string'
                                    ? source.content.slice(0, 1500)
                                    : typeof source.snippet === 'string'
                                      ? source.snippet
                                      : ''}
                              </p>
                              {source.readStatus === 'read' || source.read === true ? (
                                <small>已读取正文</small>
                              ) : (
                                <small>来源摘要</small>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    ) : null}
                  </details>
                </li>
              ))}
          </ol>
        </section>
      ))}
      <details>
        <summary className="cursor-pointer rounded py-2 leading-relaxed [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]">
          高级诊断
        </summary>
        <p className="my-2">运行 ID：{run.id}</p>
        <p className="my-2">请求追踪 ID：{run.traceId}</p>
        <Button variant="ghost" onClick={() => void navigator.clipboard.writeText(run.traceId)}>
          复制诊断 ID
        </Button>
        {approvals.map(approval => (
          <div key={String(approval.traceId)}>
            <p className="my-2">
              提案 ID：{String(approval.proposalId ?? '')} ·{' '}
              {decisions[String(approval.action)] ?? String(approval.action ?? '')} ·{' '}
              {decisions[String(approval.outcome)] ?? String(approval.outcome ?? '')}
            </p>
            <p className="my-2">源请求追踪 ID：{String(approval.sourceTraceId ?? run.traceId)}</p>
            <p className="my-2">审批追踪 ID：{String(approval.traceId)}</p>
            <Button variant="ghost" onClick={() => void navigator.clipboard.writeText(String(approval.traceId))}>
              复制审批诊断 ID
            </Button>
          </div>
        ))}
      </details>
    </div>
  );
}
