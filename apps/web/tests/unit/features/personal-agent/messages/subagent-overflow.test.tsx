import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ChainOfThought,
  ChainOfThoughtStep,
} from '../../../../../src/features/personal-agent/cuelark/chain-of-thought';
import { Conversation, ConversationContent } from '../../../../../src/features/personal-agent/cuelark/conversation';
import { Message, MessageContent } from '../../../../../src/features/personal-agent/cuelark/message';
import { Reasoning } from '../../../../../src/features/personal-agent/cuelark/reasoning';
import { SubagentGroup, SubagentRow } from '../../../../../src/features/personal-agent/cuelark/subagent';
import { Tool } from '../../../../../src/features/personal-agent/cuelark/tool';
import { DelegatedTaskList } from '../../../../../src/features/personal-agent/messages/delegated-task-list';
import type {
  AgentDelegatedTask,
  AgentDelegatedTaskDetail,
} from '../../../../../src/features/personal-agent/messages/delegated-task-meta';
import { SubagentInspector } from '../../../../../src/features/personal-agent/workspace/subagents-tab';

afterEach(() => {
  cleanup();
});

const LONG_ROLE = '第三者读者严格毒舌技术审阅官超长无空格中文标题测试用来验证横向零溢出与单行截断效果';

const LONG_GOAL =
  '请以“第一次接触 Pi，但写过 LLM 工具调用的后端/全栈开发者”的第三者读者视角，对这篇文章做一次严格、毒舌但建设性的结构与代码细节复审，并逐段核对材料 ID：`dd9e9a68-bee3-47a3-ab58-091fa548f7a3` 与 `documentId: 5975f86b-0985-473b-b7b1-63968a9b7c42` 的一致性。';

const LONG_SUMMARY =
  '基于第三者读者视角，对《读懂 Pi AI：一套接口怎么接住多家模型》（材料 ID：`dd9e9a68-bee3-47a3-ab58-091fa548f7a3`，`documentId: 5975f86b-0985-473b-b7b1-63968a9b7c42`）完成全文审阅，提出 8 处具体修改建议。';

describe('Horizontal overflow containment for long subagent roles, UUIDs, and grouped timeline rows', () => {
  it('constrains DelegatedTaskList quiet trigger and expanded SubagentGroup/SubagentRow grid tracks so single-line truncate cannot expand parent grids', () => {
    const longTask: AgentDelegatedTask = {
      id: 'child-long',
      role: LONG_ROLE,
      goal: LONG_GOAL,
      status: 'succeeded',
      summary: LONG_SUMMARY,
      iterationCount: 3,
      maxIterations: 12,
      durationMs: 216_300,
    };

    const onOpen = vi.fn();
    const { container } = render(
      <DelegatedTaskList taskId="task-long" tasks={[longTask]} onOpenDelegatedTask={onOpen} />,
    );
    const section = screen.getByRole('region', { name: '子任务' });
    const group = container.querySelector('[data-slot="subagent-group"]')!;
    const trigger = container.querySelector('[data-slot="subagent-group-trigger"]')!;

    // Collapsed quiet summary line obeys #87 grid-cols-1 + min-w-0 + max-w-full + truncate
    expect(section).toHaveClass('grid', 'grid-cols-1', 'min-w-0', 'max-w-full');
    expect(group).toHaveClass('grid', 'grid-cols-1', 'min-w-0', 'max-w-full');
    expect(trigger).toHaveClass('min-w-0', 'max-w-full');
    const summaryText = within(trigger as HTMLElement).getByText(new RegExp(LONG_ROLE));
    expect(summaryText).toHaveClass('min-w-0', 'flex-1', 'truncate');

    // Expand to inspect unified Native glass panel and row containment
    fireEvent.click(trigger);

    const panel = container.querySelector('[data-slot="subagent-group-panel"]')!;
    const list = section.querySelector('ul')!;
    const item = list.querySelector('li')!;
    const row = container.querySelector('[data-slot="subagent-row"]')!;
    const titleBtn = within(row as HTMLElement).getByRole('button', { name: new RegExp(LONG_ROLE) });

    expect(panel).toHaveClass(
      'kb-glass-panel',
      'grid',
      'grid-cols-1',
      'min-w-0',
      'max-w-full',
      'overflow-hidden',
      'rounded-kb-tile',
    );
    expect(panel).not.toHaveClass('rounded-xl');
    expect(list).toHaveClass('grid', 'grid-cols-1', 'min-w-0', 'max-w-full');
    expect(item).toHaveClass('grid', 'grid-cols-1', 'min-w-0', 'max-w-full');
    expect(row).toHaveClass('grid', 'grid-cols-1', 'min-w-0', 'max-w-full');
    expect(titleBtn).toHaveClass('min-w-0', 'max-w-full', 'truncate');
    expect(titleBtn).toHaveAttribute('title', LONG_ROLE);

    // Inline rail and raw summary leakage are completely gone
    expect(container.querySelector('[data-slot="subagent-rail"]')).toBeNull();
    expect(screen.queryByText(/dd9e9a68/)).not.toBeInTheDocument();

    fireEvent.click(titleBtn);
    expect(onOpen).toHaveBeenCalledWith('task-long', 'child-long');
  });

  it('constrains Conversation, MessageContent, ChainOfThought, Reasoning, Tool, and SubagentInspector grids', async () => {
    const runningLongTask: AgentDelegatedTask = {
      id: 'child-long-running',
      role: '内容审阅',
      goal: LONG_GOAL,
      status: 'running',
      summary: null,
      iterationCount: 2,
      maxIterations: 12,
      toolCallCount: 1,
      traceVersion: 1,
    };

    const readDetail = vi.fn(
      async (): Promise<AgentDelegatedTaskDetail> => ({
        task: runningLongTask,
        context: `背景：https://example.com/${'a'.repeat(160)}`,
        steps: [
          {
            id: 'step-long-tool',
            stepNo: 1,
            kind: 'tool_call',
            status: 'completed',
            title: 'read_document',
            detailSummary: LONG_SUMMARY,
            inputJson: JSON.stringify({ materialId: 'dd9e9a68-bee3-47a3-ab58-091fa548f7a3', goal: LONG_GOAL }),
            outputPreview: LONG_SUMMARY,
            durationMs: 216_300,
            startedAt: '2026-12-04T10:00:00Z',
          },
        ],
        materials: [],
      }),
    );

    const { container } = render(
      <Conversation viewport={{}} hasMessages atBottom scrollToBottom={() => {}}>
        <ConversationContent>
          <Message from="assistant">
            <MessageContent>
              <ChainOfThought open title={LONG_GOAL}>
                <ol>
                  <ChainOfThoughtStep status="complete">
                    <Reasoning open label={LONG_GOAL}>
                      {LONG_SUMMARY}
                    </Reasoning>
                  </ChainOfThoughtStep>
                </ol>
              </ChainOfThought>
              <Tool
                name={LONG_GOAL}
                status="success"
                input={{ id: 'dd9e9a68-bee3-47a3-ab58-091fa548f7a3' }}
                defaultOpen
              />
            </MessageContent>
          </Message>
          <SubagentInspector taskId="task-long" task={runningLongTask} readDetail={readDetail} />
        </ConversationContent>
      </Conversation>,
    );

    const log = screen.getByRole('log');
    expect(log).toHaveClass('min-w-0', 'overflow-x-hidden', 'overflow-y-auto');
    expect(container.querySelector('[data-slot="conversation"]')).toHaveClass('min-w-0');
    expect(container.querySelector('[data-slot="conversation-content"]')).toHaveClass('grid', 'grid-cols-1', 'min-w-0');
    expect(container.querySelector('[data-slot="message"]')).toHaveClass('min-w-0');
    expect(container.querySelector('[data-slot="message-content"]')).toHaveClass('grid', 'grid-cols-1', 'min-w-0');
    expect(container.querySelector('[data-slot="chain-of-thought"]')).toHaveClass('grid', 'grid-cols-1', 'min-w-0');
    expect(container.querySelector('[data-part="detail"]')).toHaveClass('min-w-0');
    expect(container.querySelector('[data-slot="reasoning"]')).toHaveClass('grid', 'grid-cols-1', 'min-w-0');
    expect(container.querySelector('[data-slot="tool"]')).toHaveClass('min-w-0', 'max-w-full', 'overflow-hidden');
    expect(container.querySelector('[data-slot="tool-trigger"]')).toHaveClass('min-w-0');

    const traceList = await screen.findByLabelText('执行轨迹步骤');
    expect(traceList).toHaveClass('grid', 'grid-cols-1', 'min-w-0');
  });

  it('renders unified SubagentGroup with TextShimmer activity, Clock timeout icon, ChevronRight drill-in, zero inline rail, and #87 containment', () => {
    const onOpen = vi.fn();
    const { container } = render(
      <DelegatedTaskList
        taskId="task-w3"
        tasks={[
          {
            id: 'child-run',
            role: '知识调研',
            goal: LONG_GOAL,
            status: 'running',
            currentActivity: `read_document · https://example.com/${'a'.repeat(120)}`,
            iterationCount: 2,
            maxIterations: 8,
            startedAt: new Date(Date.now() - 12_000).toISOString(),
          },
          {
            id: 'child-timeout',
            role: '协议对照',
            goal: '核对 OpenAPI 字段差异',
            status: 'failed',
            errorCode: 'timeout',
            errorMessage: '已保留前 2 份冻结材料',
            durationMs: 180_000,
          },
        ]}
        onOpenDelegatedTask={onOpen}
      />,
    );

    // Running row uses Cuelark TextShimmer with mapped Chinese tool label and single-line truncate
    const shimmer = container.querySelector('[data-slot="text-shimmer"]');
    expect(shimmer).not.toBeNull();
    expect(shimmer).toHaveTextContent(/^读取材料 · https:\/\/example\.com\//);
    expect(shimmer).toHaveClass('min-w-0', 'max-w-full', 'truncate');

    // Timeout row shows bare Clock icon and readable error reason with truncate
    const timeoutRow = container.querySelector('[data-slot="subagent-row"][data-status="error"]');
    expect(timeoutRow).not.toBeNull();
    expect(timeoutRow?.querySelector('[data-status-icon="timeout"]')).not.toBeNull();
    const reasonEl = within(timeoutRow as HTMLElement).getByText('执行超时 · 已保留前 2 份冻结材料');
    expect(reasonEl).toHaveClass('min-w-0', 'max-w-full', 'truncate');

    // Single unified Native 24px tile panel with inset divider and zero inline rail
    const panels = container.querySelectorAll('[data-slot="subagent-group-panel"]');
    expect(panels).toHaveLength(1);
    expect(panels[0]).toHaveClass('kb-glass-panel', 'rounded-kb-tile', 'min-w-0', 'max-w-full', 'overflow-hidden');
    expect(container.querySelectorAll('[data-slot="subagent-row"]')).toHaveLength(2);
    expect(container.querySelectorAll('[data-slot="subagent-divider"]')).toHaveLength(1);
    expect(container.querySelector('[data-slot="subagent-rail"]')).toBeNull();
    expect(screen.queryByRole('button', { name: '展开速览' })).not.toBeInTheDocument();

    // Clicking the row opens inspector directly
    fireEvent.click(screen.getByRole('button', { name: /^协议对照/ }));
    expect(onOpen).toHaveBeenCalledWith('task-w3', 'child-timeout');
  });

  it('supports standalone SubagentGroup + SubagentRow primitives across all 4 statuses with grid-cols-1 containment', () => {
    const { container } = render(
      <SubagentGroup header="4 个子智能体" defaultOpen>
        <SubagentRow
          title="知识调研"
          status="running"
          activity="读取材料 · 第 1/2 页"
          iterationMetric="2/8 轮"
          durationMetric="14s"
        />
        <SubagentRow
          title="内容审阅"
          status="done"
          subtitle="不应渲染完成态副行"
          iterationMetric="5 轮"
          durationMetric="62s"
        />
        <SubagentRow
          title="协议对照"
          status="error"
          isTimeout
          subtitle="执行超时 · 已保留前 2 份冻结材料"
          durationMetric="180s"
        />
        <SubagentRow title="深度检索" status="cancelled" subtitle="已手动停止" durationMetric="18s" />
      </SubagentGroup>,
    );

    const group = container.querySelector('[data-slot="subagent-group"]');
    const panel = container.querySelector('[data-slot="subagent-group-panel"]');
    expect(group).toHaveClass('grid', 'grid-cols-1', 'min-w-0', 'max-w-full');
    expect(panel).toHaveClass(
      'kb-glass-panel',
      'rounded-kb-tile',
      'grid',
      'grid-cols-1',
      'min-w-0',
      'max-w-full',
      'overflow-hidden',
    );

    expect(container.querySelector('[data-status="running"] [data-status-icon="running"]')).not.toBeNull();
    expect(container.querySelector('[data-status="done"] [data-part="done"]')).not.toBeNull();
    expect(container.querySelector('[data-status="error"] [data-status-icon="timeout"]')).not.toBeNull();
    expect(container.querySelector('[data-status="cancelled"] [data-status-icon="cancelled"]')).not.toBeNull();
    // Done row strictly omits subtitle
    expect(screen.queryByText('不应渲染完成态副行')).not.toBeInTheDocument();
    expect(screen.getByText('已手动停止')).toBeVisible();
  });
});
