import { fireEvent, render, screen } from '@testing-library/react';
import type { components } from '@dontskb/api-client';
import { expect, it, vi } from 'vitest';
import { AgentExecutionDetails } from '../../../../src/features/agent/agent-execution-details';
import type { AgentEvent } from '../../../../src/features/agent/agent-types';
const run: components['schemas']['AgentRunDto'] = { id: 'run', conversationId: 'conversation', clientOperationId: 'operation', status: 'completed', modelId: 'model', networkEnabled: false, traceId: 'original-trace', createdAt: '' };
const event = (sequence: number, payload: Record<string, unknown>, type = 'model_status'): AgentEvent => ({ schemaVersion: 1, conversationId: 'conversation', runId: run.id, sequence, type, payload });
it('merges started and completed steps by span and groups model and tool calls by turn', () => {
 const events = [event(1, { spanId: 'model', status: 'running', turnIndex: 1, modelCallIndex: 1 }), event(2, { spanId: 'model', status: 'completed', durationMs: 100 }), event(3, { spanId: 'tool', status: 'completed', turnIndex: 1, name: 'read_document', toolCallId: 'call-1', resultCharacters: 1234 }, 'tool_status'), event(4, { spanId: 'next', status: 'completed', turnIndex: 2 }, 'model_status')];
 const { rerender } = render(<AgentExecutionDetails run={run} events={events} />);
 expect(screen.getByText(/模型调用 2 次/)).toBeInTheDocument();
 expect(screen.getByText('第 1 轮')).toBeInTheDocument();
 expect(screen.getByText('第 2 轮')).toBeInTheDocument();
 expect(screen.queryByText(/正在执行/)).not.toBeInTheDocument();
 expect(screen.getByText(/call-1/)).toBeInTheDocument();
 expect(screen.getByText(/返回 1234 字符/)).toBeInTheDocument();
 // A snapshot may already contain completed spans while the retained stream has their starts.
 rerender(<AgentExecutionDetails run={{ ...run, timeline: events.map(e => ({ ...e.payload, type: e.type })) as unknown as NonNullable<typeof run.timeline> }} events={events.slice(0, 1)} />);
 expect(screen.getByText(/模型调用 2 次/)).toBeInTheDocument();
 expect(screen.queryByText(/正在执行/)).not.toBeInTheDocument();
});
it('shows approval links as copyable IDs and keeps the original run trace', () => {
 const writeText = vi.fn().mockResolvedValue(undefined);
 Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
 render(<AgentExecutionDetails run={run} events={[event(5, { proposalId: 'proposal-1', traceId: 'approval-trace', sourceTraceId: 'original-trace', action: 'confirm', outcome: 'applied' }, 'proposal_applied')]} />);
 expect(screen.getByText(/proposal-1/)).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button', { name: '复制诊断 ID', hidden: true }));
 expect(writeText).toHaveBeenLastCalledWith('original-trace');
 fireEvent.click(screen.getByRole('button', { name: '复制审批诊断 ID', hidden: true }));
 expect(writeText).toHaveBeenLastCalledWith('approval-trace');
});
it('merges approval events in sequence order and retains source metadata', () => {
 render(<AgentExecutionDetails run={run} events={[
  event(6, { traceId: 'approval', outcome: 'applied' }, 'proposal_applied'),
  event(5, { proposalId: 'proposal-2', traceId: 'approval', sourceTraceId: 'source-trace', action: 'confirm', outcome: 'started' }, 'proposal_executing'),
 ]} />);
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
 render(<AgentExecutionDetails run={{ ...run, timeline: [
  { type: 'tool_status', spanId: 'search', status: 'completed', name: 'search_knowledge', inputSummary: { query: '缓存' }, resultSummary: { itemCount: 2, items: [{ title: '缓存设计' }], hasMore: false } },
  { type: 'model_status', spanId: 'model', status: 'completed', timeToFirstTokenMs: 1250, usage: { inputTokens: 200, outputTokens: 40, cacheReadTokens: 100 } },
 ] }} events={[]} />);
 expect(screen.getByText('缓存')).toBeInTheDocument();
 expect(screen.getByText('缓存设计')).toBeInTheDocument();
 expect(screen.getByText(/首字耗时：1.25 秒/)).toBeInTheDocument();
 expect(screen.getByText(/缓存命中 Token：100/)).toBeInTheDocument();
 expect(screen.queryByText('此步骤没有来源记录。')).toBeNull();
});
it('explains missing summaries in older tool records', () => {
 render(<AgentExecutionDetails run={{ ...run, timeline: [{ type: 'tool_status', spanId: 'old', name: 'read_document', status: 'completed' }] }} events={[]} />);
 expect(screen.getByText('此步骤未记录输入与结果摘要。')).toBeInTheDocument();
});
