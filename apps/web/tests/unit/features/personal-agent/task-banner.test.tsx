import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { TaskBanner } from '../../../../src/features/personal-agent/messages/task-banner';

const props = { busy: false, onEdit: vi.fn(), cancel: vi.fn(), resume: vi.fn() };
it('offers edit and cancellation for queued tasks', () => {
  render(<TaskBanner {...props} status="queued" />);
  fireEvent.click(screen.getByRole('button', { name: '编辑' }));
  expect(props.onEdit).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: '撤销' }));
  expect(props.cancel).toHaveBeenCalledTimes(1);
});
it('explains an interrupted task without execution jargon', () => {
  render(<TaskBanner {...props} status="blocked" blocker="execution_interrupted" />);
  expect(screen.getByRole('status')).toHaveTextContent('上次处理意外中断。');
  expect(screen.getByRole('status')).not.toHaveTextContent(/受阻|预算|派发/);
  fireEvent.click(screen.getByRole('button', { name: '继续任务' }));
  expect(props.resume).toHaveBeenCalledTimes(1);
});
it('states the processing limit truthfully without inventing an exhausted category', () => {
  render(<TaskBanner {...props} status="blocked" blocker="agent_budget_exhausted" />);
  expect(screen.getByRole('status')).toHaveTextContent('本次处理已达到执行上限，当前结果已保留。');
  expect(screen.getByRole('status')).not.toHaveTextContent('服务端');
  expect(screen.getByRole('status')).not.toHaveTextContent('具体耗尽项');
});
it.each([
  ['model_output_incomplete', '模型未能完整返回，本次处理已暂停。'],
  ['model_stream_interrupted', '模型连接在回复完成前中断。已完成的工作已保留。'],
  ['model_output_limit', '模型已达到单次输出上限。你可以继续任务，也可以直接发送新问题。'],
  ['model_request_timeout', '等待模型响应超时，任务已暂停。'],
  ['budget_exhausted_before_dispatch', '本次处理已达到执行上限，这项操作尚未执行。'],
  ['payload_too_large', '生成内容已达到本次长度上限，当前结果已保留。'],
  ['session_revoked', '登录已失效，请重新登录后继续。'],
  ['scope_required', '材料可能超过当前模型的处理范围，请减少材料或更换模型后继续。'],
  ['tavily_not_configured', '连接网页读取服务后，可以重新抓取并读取该网页。'],
  ['unrecognized_failure', '处理已暂停，请稍后继续。'],
])('shows a concrete reason for %s without redundant budget advice', (blocker, message) => {
  render(<TaskBanner {...props} status="blocked" blocker={blocker} />);
  expect(screen.getByRole('status')).toHaveTextContent(message);
  expect(screen.getByRole('status')).not.toHaveTextContent(/受阻|预算|派发/);
});
it('distinguishes empty and partial stops without leaving a pending answer', () => {
  const deliveries = [
    { deliveryId: 'a', kind: 'answer', label: '回答用户问题', required: true, status: 'pending' },
    { deliveryId: 'b', kind: 'output', label: '报告文件', required: true, status: 'pending' },
  ] as const;
  const view = render(<TaskBanner {...props} status="cancelled" deliveries={[...deliveries]} />);
  expect(screen.getByRole('status')).toHaveTextContent('已停止 · 尚未生成回答');
  expect(screen.getByRole('status')).not.toHaveTextContent(/待处理|回答用户问题|保留/);
  expect(screen.getByRole('status')).toHaveTextContent('报告文件未完成');
  view.rerender(<TaskBanner {...props} status="cancelled" hasAnswer />);
  expect(screen.getByRole('status')).toHaveTextContent('已停止 · 已保留生成的回答');
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});
it('reports only confirmed edit progress after a timeout', () => {
  const timeout = { ...props, status: 'blocked' as const, blocker: 'model_request_timeout' };
  const view = render(<TaskBanner {...timeout} />);
  const banner = screen.getByRole('status');
  expect(banner).not.toHaveTextContent(/保存|下一段/);
  view.rerender(<TaskBanner {...timeout} editProgress={{ savedSegments: 0, readBeforeSave: true }} />);
  expect(banner).toHaveTextContent('本次已读取文章，尚无文章修改的保存回执。');
  expect(banner).not.toHaveTextContent('编辑目标');
  view.rerender(<TaskBanner {...timeout} editProgress={{ savedSegments: 0, nextSegmentLabel: '概览' }} />);
  expect(banner).toHaveTextContent('当前编辑目标尚无分段保存回执。下一段是「概览」。');
  view.rerender(<TaskBanner {...timeout} editProgress={{ savedSegments: 1 }} />);
  expect(banner).toHaveTextContent('已保存 1 段。');
  expect(banner).not.toHaveTextContent(/版本|最近保存|下一段/);
  const saved = { savedSegments: 2, documentId: 'article-a', nextSegmentLabel: '异常恢复' };
  view.rerender(<TaskBanner {...timeout} editProgress={{ ...saved, nextDocumentId: 'article-b' }} />);
  expect(banner).toHaveTextContent('另一篇文章的下一段是「异常恢复」。');
  view.rerender(<TaskBanner {...timeout} editProgress={{ ...saved, nextDocumentId: 'article-a' }} />);
  expect(banner).not.toHaveTextContent('另一篇文章');
});
it('disables actions while busy and renders nothing for completed tasks', () => {
  const view = render(<TaskBanner {...props} status="queued" busy />);
  expect(screen.getByRole('button', { name: '撤销' })).toBeDisabled();
  view.rerender(<TaskBanner {...props} status="completed" />);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

it.each(['tavily_research_pending', 'tavily_research_unknown', 'tavily_research_failed', 'document_candidate_pending'])(
  'falls back to generic pause copy for removed legacy blocker %s',
  blocker => {
    render(<TaskBanner {...props} status="blocked" blocker={blocker} />);
    expect(screen.getByRole('status')).toHaveTextContent('处理已暂停，请稍后继续。');
  },
);

it('presents an explicit stop as a neutral stopped state instead of a blocker', () => {
  render(<TaskBanner {...props} status="blocked" blocker="execution_stopped" />);
  expect(screen.getByRole('status')).not.toHaveTextContent('受阻');
  expect(screen.getByRole('status')).toHaveTextContent('已停止');
});

const answerGap = {
  deliveryId: 'answer',
  kind: 'answer',
  label: '回答用户问题',
  required: true,
  status: 'incomplete',
  reason: 'model_output_incomplete',
  nextAction: 'provide_final_answer',
} as const;

it('renders research_check_failed and answer_citations_unverified with distinct guidance', () => {
  const view = render(<TaskBanner {...props} status="blocked" blocker="research_check_failed" />);
  expect(screen.getByRole('status')).toHaveTextContent('研究结果尚未核实。');
  view.rerender(
    <TaskBanner
      {...props}
      status="blocked"
      blocker="answer_citations_unverified"
      deliveries={[{ ...answerGap, reason: 'answer_citations_unverified' }]}
    />,
  );
  expect(screen.getAllByText('回答中的引用缺少阅读记录。')).toHaveLength(1);
});

it.each(['running', 'stopping', 'waiting_confirmation'] as const)(
  'ignores an earlier incomplete assessment while %s',
  status => {
    render(<TaskBanner {...props} status={status} blocker="model_output_incomplete" deliveries={[answerGap]} />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  },
);

it('keeps real gaps while hiding duplicate reasons and internal actions', () => {
  render(
    <TaskBanner
      {...props}
      status="blocked"
      blocker="model_output_incomplete"
      deliveries={[
        answerGap,
        { ...answerGap, deliveryId: 'table', label: '汇总表格', reason: 'internal_failure', nextAction: 'custom_tool' },
        { ...answerGap, deliveryId: 'proposal', label: '待审提案', status: 'pending_approval' },
        { ...answerGap, deliveryId: 'optional', label: '可选产物', required: false },
      ]}
    />,
  );
  expect(screen.getAllByText('模型未能完整返回，本次处理已暂停。')).toHaveLength(1);
  expect(screen.getByRole('list', { name: '未完成交付项' }).children).toHaveLength(2);
  expect(screen.getByRole('status')).not.toHaveTextContent(
    /下一步|provide_final_answer|internal_failure|custom_tool|待审提案|可选产物/,
  );
  expect(screen.getByRole('button', { name: '继续任务' })).toBeEnabled();
});

it.each(['cancelled', 'completed'] as const)('never offers resume for a final %s task with a gap', status => {
  render(<TaskBanner {...props} status={status} deliveries={[answerGap]} />);
  expect(screen.getByRole('status')).toHaveTextContent(status === 'cancelled' ? '尚未生成回答' : '回答用户问题');
  expect(screen.queryByRole('button', { name: '继续任务' })).not.toBeInTheDocument();
});

it.each(['blocked', 'cancelled'] as const)('preserves reconciliation guidance when %s', status => {
  render(<TaskBanner {...props} status={status} deliveries={[{ ...answerGap, status: 'unknown' }]} />);
  expect(screen.getByRole('status')).toHaveTextContent('外部操作结果尚未核实');
  expect(screen.queryByRole('button', { name: '继续任务' })).not.toBeInTheDocument();
});

it('prefers server-authoritative blockerMessage before falling back to local blockerReasons', () => {
  render(
    <TaskBanner
      {...props}
      status="blocked"
      blocker="model_request_timeout"
      blockerMessage="服务端给出的自定义暂停说明。"
    />,
  );
  expect(screen.getByRole('status')).toHaveTextContent('服务端给出的自定义暂停说明。');
  expect(screen.getByRole('status')).not.toHaveTextContent('等待模型响应超时');
});
