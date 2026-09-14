import { fireEvent, render, screen } from '@testing-library/react';
import type { components } from '@dontskb/api-client';
import { expect, it, vi } from 'vitest';
import { AgentExecutionDetails } from '../../../../src/features/agent/agent-execution-details';
import type { AgentEvent } from '../../../../src/features/agent/agent-types';
const run: components['schemas']['AgentRunDto'] = {
  id: 'run',
  taskId: 'task',
  conversationId: 'conversation',
  clientOperationId: 'operation',
  status: 'completed',
  modelId: 'model',
  networkEnabled: false,
  traceId: 'original-trace',
  createdAt: '',
};
const event = (sequence: number, payload: Record<string, unknown>, type = 'model_status'): AgentEvent => ({
  schemaVersion: 1,
  conversationId: 'conversation',
  runId: run.id,
  sequence,
  type,
  payload,
});
it('merges started and completed steps by span and groups model and tool calls by turn', () => {
  const events = [
    event(1, { spanId: 'model', status: 'running', turnIndex: 1, modelCallIndex: 1 }),
    event(2, { spanId: 'model', status: 'completed', durationMs: 100 }),
    event(
      3,
      {
        spanId: 'tool',
        status: 'completed',
        turnIndex: 1,
        name: 'read_document',
        toolCallId: 'call-1',
        resultCharacters: 1234,
      },
      'tool_status',
    ),
    event(4, { spanId: 'next', status: 'completed', turnIndex: 2 }, 'model_status'),
  ];
  const { rerender } = render(<AgentExecutionDetails run={run} events={events} />);
  expect(screen.getByText(/模型调用 2 次/)).toBeInTheDocument();
  expect(screen.getByText('第 1 轮')).toBeInTheDocument();
  expect(screen.getByText('第 2 轮')).toBeInTheDocument();
  expect(screen.queryByText(/正在执行/)).not.toBeInTheDocument();
  expect(screen.getByText(/call-1/)).toBeInTheDocument();
  expect(screen.getByText(/返回 1234 字符/)).toBeInTheDocument();
  // A snapshot may already contain completed spans while the retained stream has their starts.
  rerender(
    <AgentExecutionDetails
      run={{
        ...run,
        timeline: events.map(e => ({ ...e.payload, type: e.type })) as unknown as NonNullable<typeof run.timeline>,
      }}
      events={events.slice(0, 1)}
    />,
  );
  expect(screen.getByText(/模型调用 2 次/)).toBeInTheDocument();
  expect(screen.queryByText(/正在执行/)).not.toBeInTheDocument();
});
it('shows approval links as copyable IDs and keeps the original run trace', () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  render(
    <AgentExecutionDetails
      run={run}
      events={[
        event(
          5,
          {
            proposalId: 'proposal-1',
            traceId: 'approval-trace',
            sourceTraceId: 'original-trace',
            action: 'confirm',
            outcome: 'applied',
          },
          'proposal_applied',
        ),
      ]}
    />,
  );
  expect(screen.getByText(/proposal-1/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '复制诊断 ID', hidden: true }));
  expect(writeText).toHaveBeenLastCalledWith('original-trace');
  fireEvent.click(screen.getByRole('button', { name: '复制审批诊断 ID', hidden: true }));
  expect(writeText).toHaveBeenLastCalledWith('approval-trace');
});
it('merges approval events in sequence order and retains source metadata', () => {
  render(
    <AgentExecutionDetails
      run={run}
      events={[
        event(6, { traceId: 'approval', outcome: 'applied' }, 'proposal_applied'),
        event(
          5,
          {
            proposalId: 'proposal-2',
            traceId: 'approval',
            sourceTraceId: 'source-trace',
            action: 'confirm',
            outcome: 'started',
          },
          'proposal_executing',
        ),
      ]}
    />,
  );
  expect(screen.getAllByRole('button', { name: '复制审批诊断 ID', hidden: true })).toHaveLength(1);
  expect(screen.getByText(/proposal-2 · 确认 · 已应用/)).toBeInTheDocument();
  expect(screen.getByText(/源请求追踪 ID：source-trace/)).toBeInTheDocument();
});
it.each([
  ['persistence_failed', '运行记录保存失败，请稍后重试。'],
  ['timeout', '运行超时，请缩小请求范围后重试。'],
  ['cancelled', '运行已停止。'],
  ['context_budget_exceeded', '附加内容超过限制，请减少内容后重试。'],
  ['model_budget_exceeded', '模型调用次数达到限制，请缩小请求范围后重试。'],
])('explains the %s run outcome', (errorCode, message) => {
  render(<AgentExecutionDetails run={{ ...run, errorCode }} events={[]} />);
  expect(screen.getByText(message)).toBeInTheDocument();
});

it('renders persisted input/result summaries and model timing without misleading source placeholders', () => {
  render(
    <AgentExecutionDetails
      run={{
        ...run,
        timeline: [
          {
            type: 'tool_status',
            spanId: 'search',
            status: 'completed',
            name: 'search_knowledge',
            inputSummary: { query: '缓存' },
            resultSummary: { itemCount: 2, items: [{ title: '缓存设计' }], hasMore: false },
          },
          {
            type: 'model_status',
            spanId: 'model',
            status: 'completed',
            timeToFirstTokenMs: 1250,
            usage: { inputTokens: 200, outputTokens: 40, cacheReadTokens: 100 },
          },
        ],
      }}
      events={[]}
    />,
  );
  expect(screen.getByText('缓存')).toBeInTheDocument();
  expect(screen.getByText('缓存设计')).toBeInTheDocument();
  expect(screen.getByText(/首字耗时：1.25 秒/)).toBeInTheDocument();
  expect(screen.getByText(/缓存命中 Token：100/)).toBeInTheDocument();
  expect(screen.queryByText('此步骤没有来源记录。')).toBeNull();
});
it('explains missing summaries in older tool records', () => {
  render(
    <AgentExecutionDetails
      run={{ ...run, timeline: [{ type: 'tool_status', spanId: 'old', name: 'read_document', status: 'completed' }] }}
      events={[]}
    />,
  );
  expect(screen.getByText('此步骤未记录输入与结果摘要。')).toBeInTheDocument();
});

it('explains a failed write step with the structured repair facts', () => {
  render(
    <AgentExecutionDetails
      run={run}
      events={[
        event(
          1,
          {
            spanId: 'tool',
            name: 'prepare_change',
            status: 'failed',
            errorCode: 'content_invalid',
            retryable: true,
            failureDetail: {
              editIndex: 1,
              issueCount: 2,
              issues: [
                { code: 'unknown_node', path: [0, 'content'], message: '不支持的节点', blockId: 'intro' },
                { code: 'missing_attribute', path: [1], message: '缺少 assetId' },
              ],
            },
          },
          'tool_status',
        ),
      ]}
    />,
  );
  expect(screen.getByText('生成内容提案 · 失败')).toBeInTheDocument();
  expect(screen.getByText('生成的内容未通过校验，助手需要按提示修正。')).toBeInTheDocument();
  expect(screen.getByText(/第 2 处修改/)).toBeInTheDocument();
  expect(screen.getByText(/内容校验问题 2 处/)).toBeInTheDocument();
  expect(screen.getByText(/intro · 不支持的节点（路径 0 \/ content）/)).toBeInTheDocument();
  expect(screen.getByText(/缺少 assetId（路径 1）/)).toBeInTheDocument();
  expect(screen.queryByText(/此步骤失败：content_invalid/)).toBeNull();
});

it('shows the authoritative revision pair when a write is stale', () => {
  render(
    <AgentExecutionDetails
      run={run}
      events={[
        event(
          1,
          {
            spanId: 'tool',
            name: 'prepare_change',
            status: 'failed',
            errorCode: 'revision_conflict',
            retryable: true,
            failureDetail: { expected: 5, provided: 4, source: 'document' },
          },
          'tool_status',
        ),
      ]}
    />,
  );
  expect(screen.getByText('文章版本已变化，助手需要重新读取当前版本。')).toBeInTheDocument();
  expect(screen.getByText(/当前版本 5，请求基于版本 4/)).toBeInTheDocument();
});

it('lists candidate blocks when a literal match is ambiguous', () => {
  render(
    <AgentExecutionDetails
      run={run}
      events={[
        event(
          1,
          {
            spanId: 'tool',
            name: 'prepare_change',
            status: 'failed',
            errorCode: 'ambiguous_target',
            retryable: true,
            failureDetail: {
              blockId: 'p1',
              matchCount: 2,
              candidates: [{ blockId: 'p2', type: 'paragraph' }],
              excerpt: '联合索引按定义顺序匹配',
            },
          },
          'tool_status',
        ),
      ]}
    />,
  );
  expect(screen.getByText(/匹配到 2 处/)).toBeInTheDocument();
  expect(screen.getByText(/内容块：p1/)).toBeInTheDocument();
  expect(screen.getByText(/p2 · paragraph/)).toBeInTheDocument();
  expect(screen.getByText(/联合索引按定义顺序匹配/)).toBeInTheDocument();
});

it('explains why a bound proposal can no longer be refined', () => {
  render(
    <AgentExecutionDetails
      run={run}
      events={[
        event(
          1,
          {
            spanId: 'tool',
            name: 'prepare_change',
            status: 'failed',
            errorCode: 'proposal_state_conflict',
            retryable: false,
            failureDetail: {
              proposalState: {
                proposalId: 'proposal-9',
                status: 'pending',
                action: 'create',
                refinable: false,
                reason: 'page_proposal',
              },
            },
          },
          'tool_status',
        ),
      ]}
    />,
  );
  expect(screen.getByText('该提案已不能再修改，助手需要停止这次细化。')).toBeInTheDocument();
  expect(screen.getByText(/proposal-9 · 该提案是页面操作，不能用于正文修改/)).toBeInTheDocument();
});

it('renders the bounded edit projection of a write request', () => {
  render(
    <AgentExecutionDetails
      run={run}
      events={[
        event(
          1,
          {
            spanId: 'tool',
            name: 'prepare_change',
            status: 'completed',
            inputSummary: {
              documentId: 'doc',
              baseRevision: 3,
              summary: '补全索引文章',
              editCount: 3,
              editsTruncated: false,
              edits: [
                { type: 'replace', blockId: 'intro', markdownCharacters: 120 },
                { type: 'insert', afterBlockId: 'intro', blocks: 2 },
                { type: 'replace_text', blockId: 'p2', find: '索引', replaceAll: true },
              ],
            },
          },
          'tool_status',
        ),
      ]}
    />,
  );
  expect(screen.getByText('补全索引文章')).toBeInTheDocument();
  expect(screen.getByText(/共 3 处修改/)).toBeInTheDocument();
  expect(screen.getByText(/替换内容块 intro · Markdown 120 字符/)).toBeInTheDocument();
  expect(screen.getByText(/插入 到 intro 之后 · 结构块 2 个/)).toBeInTheDocument();
  expect(screen.getByText(/替换文字 p2 · 查找 “索引” · 全部匹配/)).toBeInTheDocument();
});

it.each([
  ['read_web_page', '读取网页'],
  ['read_change_receipts', '查看写入回执'],
  ['read_trash', '查看回收站'],
])('labels the %s tool', (name, label) => {
  render(
    <AgentExecutionDetails run={run} events={[event(1, { spanId: name, name, status: 'completed' }, 'tool_status')]} />,
  );
  expect(screen.getByText(new RegExp(`${label} · 已完成`))).toBeInTheDocument();
});
it('shows failed-step notice even if the run completed, without declaring the task failed', () => {
  render(
    <AgentExecutionDetails
      run={run}
      events={[
        event(1, { spanId: 'bad', status: 'failed', name: 'read_document', errorCode: 'not_found' }, 'tool_status'),
        event(2, { spanId: 'good', status: 'completed', name: 'read_document' }, 'tool_status'),
      ]}
    />,
  );
  expect(
    screen.getByText('本次有 1 个失败步骤，后续可能已修复；请结合最终答复和提案状态确认结果。'),
  ).toBeInTheDocument();
});
