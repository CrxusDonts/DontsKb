import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ChainOfThought,
  ChainOfThoughtStep,
} from '../../../../../src/features/personal-agent/cuelark/chain-of-thought';
import { Conversation, ConversationContent } from '../../../../../src/features/personal-agent/cuelark/conversation';
import { Message, MessageContent } from '../../../../../src/features/personal-agent/cuelark/message';
import { Reasoning } from '../../../../../src/features/personal-agent/cuelark/reasoning';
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

const LONG_GOAL =
  '请以“第一次接触 Pi，但写过 LLM 工具调用的后端/全栈开发者”的第三者读者视角，对这篇文章做一次严格、毒舌但建设性的结构与代码细节复审，并逐段核对材料 ID：`dd9e9a68-bee3-47a3-ab58-091fa548f7a3` 与 `documentId: 5975f86b-0985-473b-b7b1-63968a9b7c42` 的一致性。';

const LONG_SUMMARY =
  '基于第三者读者视角，对《读懂 Pi AI：一套接口怎么接住多家模型》（材料 ID：`dd9e9a68-bee3-47a3-ab58-091fa548f7a3`，`documentId: 5975f86b-0985-473b-b7b1-63968a9b7c42`）完成全文审阅，提出 8 处具体修改建议。';

describe('Horizontal overflow containment for long subagent goals, UUIDs, and timeline rows', () => {
  it('constrains DelegatedTaskList grid tracks and card text so single-line truncate cannot expand parent grids', () => {
    const longTask: AgentDelegatedTask = {
      id: 'child-long',
      role: '第三者读者严格毒舌技术审阅官',
      goal: LONG_GOAL,
      status: 'succeeded',
      summary: LONG_SUMMARY,
      iterationCount: 3,
      maxIterations: 12,
      durationMs: 216_300,
    };

    const { container } = render(<DelegatedTaskList taskId="task-long" tasks={[longTask]} />);
    const section = screen.getByRole('region', { name: '子任务' });
    const list = section.querySelector('ul')!;
    const item = list.querySelector('li')!;
    const card = container.querySelector('[data-delegated-card]')!;
    const goalParagraph = screen.getByText(LONG_GOAL);
    const previewParagraph = screen.getByText(LONG_SUMMARY);

    // Every CSS Grid ancestor must use minmax(0, 1fr) (grid-cols-1) + min-w-0 so truncate's nowrap min-content stays bounded.
    expect(section).toHaveClass('grid', 'grid-cols-1', 'min-w-0', 'max-w-full');
    expect(list).toHaveClass('grid', 'grid-cols-1', 'min-w-0', 'max-w-full');
    expect(item).toHaveClass('min-w-0');
    expect(card).toHaveClass('min-w-0', 'max-w-full', 'overflow-hidden');
    expect(goalParagraph).toHaveClass('min-w-0', 'max-w-full', 'truncate');
    expect(goalParagraph).toHaveAttribute('title', LONG_GOAL);
    expect(previewParagraph).toHaveClass('min-w-0', 'max-w-full', 'truncate');

    // Role pill truncates gracefully in narrow panels instead of overflowing the header row.
    const roleText = within(section).getByText('第三者读者严格毒舌技术审阅官');
    expect(roleText).toHaveClass('truncate');
    expect(roleText.parentElement).toHaveClass('min-w-0', 'max-w-full');

    // Expanding inline summary (when no external pane callback) wraps unbroken UUIDs cleanly.
    fireEvent.click(within(section).getByRole('button', { name: /第三者读者严格毒舌技术审阅官/ }));
    expect(previewParagraph).toHaveClass('whitespace-pre-wrap', 'break-words', '[overflow-wrap:anywhere]');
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
});
