import { executionSteps } from './agent-execution-steps';
import type { AgentEvent, AgentSnapshot } from './agent-types';
export const executionStepLabels: Record<string, string> = {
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
  web_extract: '读取网页',
};
export const executionStatusLabels: Record<string, string> = {
  running: '正在执行',
  completed: '已完成',
  failed: '失败',
  started: '已开始',
  success: '已完成',
  cancelled: '已停止',
};
/** This is observed execution, distinct from the task's acceptance and write outcome. */
export function AgentExecutionProgress({ run, events }: { run: AgentSnapshot['runs'][number]; events: AgentEvent[] }) {
  const steps = executionSteps(run, events).filter(step => executionStatusLabels[String(step.status)]);
  if (!steps.length) return null;
  return (
    <ol className="agent-execution-progress" aria-label="本轮执行阶段">
      {steps.map((step, index) => (
        <li key={String(step.spanId ?? index)} data-status={String(step.status)}>
          <span aria-hidden="true" className="agent-stage-dot" />
          <span>
            {step.type === 'model_status' ? '模型思考' : (executionStepLabels[String(step.name)] ?? '工具操作')} ·{' '}
            {executionStatusLabels[String(step.status)]}
          </span>
        </li>
      ))}
    </ol>
  );
}
