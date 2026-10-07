import { AgentActivity, type AgentActivityItem } from '@dontskb/ui/agent-activity';
import { AgentToolResult } from '@dontskb/ui/agent-tool-result';
import { AgentExecutionDetails } from './agent-execution-details';
import { executionSteps } from './agent-execution-steps';
import { agentStatusLabels } from './agent-turns';
import type { AgentEvent, AgentSnapshot } from './agent-types';

const toolLabels: Record<string, string> = {
  cite_document_block: '核对引用',
  read_document_relations: '查看文章关联',
  read_proposal: '阅读上一版提案',
  search_knowledge: '搜索知识库',
  read_attached_context: '读取附加上下文',
  read_document: '读取文章',
  read_tree: '查看文章目录',
  prepare_change: '准备修改',
  prepare_page_operation: '准备页面操作',
  web_search: '搜索网页',
  web_extract: '阅读网页',
};
export function AgentRunActivity({
  run,
  events,
  onOpenDocument,
}: {
  run: AgentSnapshot['runs'][number];
  events: AgentEvent[];
  onOpenDocument?: ((id: string, blockId?: string) => void) | undefined;
}) {
  const steps = executionSteps(run, events);
  const active = [...steps].reverse().find(step => ['started', 'running'].includes(String(step.status)));
  const statusLabels: Record<string, string> = {
    started: '已开始',
    running: '进行中',
    completed: '已完成',
    success: '已完成',
    failed: '失败',
    cancelled: '已取消',
  };
  const items: AgentActivityItem[] = steps.map((step, index) => {
    const status = String(step.status);
    const tool = toolLabels[String(step.name)] ?? String(step.name ?? '模型请求');
    const resultStatus = ['started', 'running'].includes(status)
      ? 'running'
      : ['completed', 'success'].includes(status)
        ? 'success'
        : status === 'failed'
          ? 'error'
          : status === 'cancelled'
            ? 'cancelled'
            : undefined;
    return {
      id: String(step.spanId ?? index),
      type: 'text',
      content: resultStatus ? (
        <AgentToolResult
          tool={tool}
          title={`${tool} · ${statusLabels[status] ?? status}`}
          status={resultStatus}
          collapseOnComplete={false}
        >
          <p className="m-0 text-xs text-muted">
            {typeof step.error === 'string'
              ? step.error
              : typeof step.summary === 'string'
                ? step.summary
                : resultStatus === 'error'
                  ? '此项操作失败'
                  : resultStatus === 'cancelled'
                    ? '此项操作已取消'
                    : resultStatus === 'success'
                      ? '此项操作已完成'
                      : '此项操作进行中'}
          </p>
        </AgentToolResult>
      ) : (
        <p className="m-0 text-xs">
          {tool} · {status || '状态未提供'}
        </p>
      ),
    };
  });
  const label =
    run.status === 'running'
      ? (toolLabels[String(active?.name)] ?? '正在处理…')
      : (agentStatusLabels[run.status] ?? run.status);
  return (
    <div className="agent-run my-2 text-xs text-muted">
      <AgentActivity
        items={items}
        status={run.status === 'running' ? 'working' : 'complete'}
        activeLabel={<>{label} · 查看过程</>}
        summary={<>{label} · 查看过程</>}
        collapseOnComplete={false}
        contentClassName="space-y-2"
      />
      <details className="mt-1">
        <summary className="cursor-pointer py-2">高级执行详情</summary>
        <AgentExecutionDetails run={run} events={events} onOpenDocument={onOpenDocument} />
      </details>
    </div>
  );
}
