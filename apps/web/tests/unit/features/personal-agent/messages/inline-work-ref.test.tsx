import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { parseInlineWorkRef } from '../../../../../src/features/personal-agent/messages/inline-work-ref-chip';
import { StandaloneMessageRow } from '../../../../../src/features/personal-agent/messages/standalone-message';
import { TaskMessage } from '../../../../../src/features/personal-agent/messages/task-message';
import type {
  ConversationMessage,
  PersonalTask,
  WorkRefSummary,
} from '../../../../../src/features/personal-agent/runtime/task-stream';

const now = '2026-12-10T05:00:00Z';

function makeTask(overrides: Partial<PersonalTask> = {}): PersonalTask {
  return {
    id: 'task-ref-1',
    conversationId: 'conv-ref-1',
    goal: '生成报告并关联资料',
    goalRevision: 1,
    status: 'completed',
    modelId: 'm-1',
    answer: '',
    materials: [],
    usedSources: [],
    proposals: [],
    deliveries: [],
    workspaceOutputs: [],
    modelRequests: 1,
    toolCalls: 2,
    activeMillis: 2400,
    historyTurns: 0,
    historyOmitted: 0,
    authorization: 1,
    plan: '',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('parseInlineWorkRef', () => {
  it('parses the three canonical case-sensitive URI forms and rejects malformed or unexpanded URIs', () => {
    expect(parseInlineWorkRef('dontskb-ref:output:task-1/out-2')).toEqual({
      kind: 'output',
      taskId: 'task-1',
      outputId: 'out-2',
    });
    expect(parseInlineWorkRef('dontskb-ref:doc:doc-42')).toEqual({
      kind: 'document',
      documentId: 'doc-42',
    });
    expect(parseInlineWorkRef('dontskb-ref:capture:cap-9')).toEqual({
      kind: 'capture',
      captureId: 'cap-9',
    });

    // Reject unexpanded handles, uppercase variants, missing/extra segments, traversal segments
    for (const invalid of [
      undefined,
      '',
      'dontskb-ref:',
      'dontskb-ref:o99',
      'dontskb-ref:d1',
      'dontskb-ref:c2',
      'dontskb-ref:Output:task-1/out-2',
      'dontskb-ref:DOC:doc-42',
      'dontskb-ref:Capture:cap-9',
      'DONTSKB-REF:doc:doc-42',
      'dontskb-ref:output:task-only',
      'dontskb-ref:output:task-1/out-2/extra',
      'dontskb-ref:output:/out-2',
      'dontskb-ref:output:task-1/',
      'dontskb-ref:output:../out-2',
      'dontskb-ref:doc:a/b',
      'dontskb-ref:capture:..',
      'https://example.com',
    ]) {
      expect(parseInlineWorkRef(invalid)).toBeNull();
    }
  });
});

describe('InlineWorkRefChip in TaskMessage and StandaloneMessageRow', () => {
  it('renders canonical output, doc, and capture chips alongside dontskb-material citations and wires click handlers', () => {
    const onOpenWorkspaceOutput = vi.fn();
    const onOpenWorkRef = vi.fn();
    const htmlOutput = {
      id: 'out-html',
      relativePath: 'outputs/q4_dashboard.html',
      workspacePath: '/home/user/workspace/outputs/q4_dashboard.html',
      fileName: 'q4_dashboard.html',
      role: 'output' as const,
      contentType: 'text/html',
      size: 62_464,
      sha256: 'a'.repeat(64),
      assetId: 'asset-html',
      sourceKind: 'explicit' as const,
      version: 4,
      createdAt: now,
      updatedAt: now,
    };
    const material = {
      id: 'mat-1',
      title: '季度复盘依据',
      documentId: 'doc-99',
      captureId: null,
      externalSource: null,
      revision: 3,
      sha256: 'm'.repeat(64),
      characters: 200,
      readCharacters: 200,
      byteSize: 200,
      card: {
        kind: 'document' as const,
        subtitle: '修订 v3',
        summary: '核心数据来源',
        url: null,
        items: [],
      },
    };
    const references: WorkRefSummary[] = [
      {
        ref: { refType: 'document', documentId: 'doc-99', revision: 3 },
        title: '季度复盘文档',
        status: 'document',
        sourceTaskId: 'task-ref-1',
        goalRevision: 1,
        touchedAt: now,
      },
      {
        ref: { refType: 'capture', captureId: 'cap-7', revision: 2 },
        title: '客户访谈摘录',
        status: 'capture',
        sourceTaskId: 'task-ref-1',
        goalRevision: 1,
        touchedAt: now,
      },
      {
        ref: {
          refType: 'output',
          sourceTaskId: 'task-prev',
          outputId: 'out-csv',
          version: 2,
          sha256: 'c'.repeat(64),
          relativePath: 'outputs/metrics.csv',
        },
        title: 'metrics.csv',
        status: 'output',
        sourceTaskId: 'task-prev',
        goalRevision: 1,
        touchedAt: now,
      },
    ];

    const task = makeTask({
      answer: [
        '已发布交互页 [q4_dashboard.html](dontskb-ref:output:task-ref-1/out-html)，',
        '并参考历史表格 [metrics.csv](dontskb-ref:output:task-prev/out-csv)、',
        '未缓存产物 [extra.png](dontskb-ref:output:task-other/out-missing)、',
        '文档 [季度复盘文档](dontskb-ref:doc:doc-99) 与',
        '收集卡片 [客户访谈摘录](dontskb-ref:capture:cap-7)[依据](dontskb-material:mat-1)。',
      ].join(''),
      materials: [material],
      usedSources: [{ sourceTaskId: 'task-ref-1', material }],
      workspaceOutputs: [htmlOutput],
    });

    render(
      <TaskMessage
        task={task}
        busy={false}
        pending={null}
        save={vi.fn(async () => 'acknowledged' as const)}
        read={vi.fn()}
        references={references}
        activeWorkspaceOutput={{
          kind: 'output',
          taskId: 'task-ref-1',
          id: 'out-html',
          version: 4,
          sha256: 'a'.repeat(64),
        }}
        onOpenWorkspaceOutput={onOpenWorkspaceOutput}
        onOpenWorkRef={onOpenWorkRef}
      />,
    );

    const answer = screen.getByLabelText('Agent 回答');

    // Material citation remains intact as superscript [1]
    const citation = within(answer).getByRole('button', { name: '引用 1：季度复盘依据' });
    expect(citation).toHaveAttribute('data-slot', 'inline-citation');
    expect(citation).toHaveTextContent('1');

    // Active current-task output chip
    const htmlChip = within(answer).getByRole('button', { name: 'q4_dashboard.html' });
    expect(htmlChip).toHaveAttribute('data-slot', 'inline-work-ref');
    expect(htmlChip).toHaveAttribute('data-ref-kind', 'output');
    expect(htmlChip).toHaveAttribute('data-active', 'true');
    expect(htmlChip).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(htmlChip);
    expect(onOpenWorkspaceOutput).toHaveBeenLastCalledWith({
      kind: 'output',
      taskId: 'task-ref-1',
      id: 'out-html',
      version: 4,
      sha256: 'a'.repeat(64),
    });

    // Cross-task output chip resolved via session references
    const csvChip = within(answer).getByRole('button', { name: 'metrics.csv' });
    expect(csvChip).toHaveAttribute('data-ref-kind', 'output');
    expect(csvChip).not.toHaveAttribute('data-active');
    fireEvent.click(csvChip);
    expect(onOpenWorkspaceOutput).toHaveBeenLastCalledWith({
      kind: 'output',
      taskId: 'task-prev',
      id: 'out-csv',
      version: 2,
      sha256: 'c'.repeat(64),
    });

    // Fallback output chip when not yet present locally
    const fallbackChip = within(answer).getByRole('button', { name: 'extra.png' });
    fireEvent.click(fallbackChip);
    expect(onOpenWorkspaceOutput).toHaveBeenLastCalledWith({
      kind: 'output',
      taskId: 'task-other',
      id: 'out-missing',
      version: 0,
    });

    // Document chip calls onOpenWorkRef
    const docChip = within(answer).getByRole('button', { name: '季度复盘文档' });
    expect(docChip).toHaveAttribute('data-ref-kind', 'document');
    fireEvent.click(docChip);
    expect(onOpenWorkRef).toHaveBeenLastCalledWith({
      refType: 'document',
      documentId: 'doc-99',
      revision: 3,
    });

    // Capture chip calls onOpenWorkRef
    const captureChip = within(answer).getByRole('button', { name: '客户访谈摘录' });
    expect(captureChip).toHaveAttribute('data-ref-kind', 'capture');
    fireEvent.click(captureChip);
    expect(onOpenWorkRef).toHaveBeenLastCalledWith({
      refType: 'capture',
      captureId: 'cap-7',
      revision: 2,
    });
  });

  it('falls back to AgentInternalLink for doc and capture chips when onOpenWorkRef is omitted', () => {
    const task = makeTask({
      answer: '查看 [架构说明](dontskb-ref:doc:doc-1) 和 [原始摘录](dontskb-ref:capture:cap-2)。',
    });

    render(
      <TaskMessage
        task={task}
        busy={false}
        pending={null}
        save={vi.fn(async () => 'acknowledged' as const)}
        read={vi.fn()}
      />,
    );

    const answer = screen.getByLabelText('Agent 回答');
    const docLink = within(answer).getByRole('link', { name: '架构说明' });
    expect(docLink).toHaveAttribute('data-slot', 'inline-work-ref');
    expect(docLink).toHaveAttribute('href', '/documents/doc-1');

    const captureLink = within(answer).getByRole('link', { name: '原始摘录' });
    expect(captureLink).toHaveAttribute('data-slot', 'inline-work-ref');
    expect(captureLink).toHaveAttribute('href', '/captures/cap-2');
  });

  it('quietly degrades malformed or unexpanded dontskb-ref links to plain text in final, interim, and standalone messages', () => {
    const malformed =
      '未展开 [草稿产物](dontskb-ref:o99)、大写 [文档](dontskb-ref:DOC:doc-1) 与残缺 [文件](dontskb-ref:output:only-task)。';

    const { rerender } = render(
      <TaskMessage
        task={makeTask({ answer: malformed })}
        busy={false}
        pending={null}
        save={vi.fn(async () => 'acknowledged' as const)}
        read={vi.fn()}
      />,
    );

    const answer = screen.getByLabelText('Agent 回答');
    expect(answer).toHaveTextContent('未展开 草稿产物、大写 文档 与残缺 文件。');
    expect(answer.textContent).not.toContain('来源未核实');
    expect(answer.querySelector('[data-slot="inline-work-ref"]')).toBeNull();
    expect(within(answer).queryByRole('link')).toBeNull();
    expect(within(answer).queryByRole('button')).toBeNull();

    // Interim / ClosedMessage also safely degrades malformed refs and supports valid refs
    const interimTask = makeTask({
      status: 'blocked',
      blocker: 'model_stream_interrupted',
      closedMessages: [{ id: 'cm-1', text: '过程提到 [未展开](dontskb-ref:o99) 与 [说明](dontskb-ref:doc:doc-5)。' }],
    });
    rerender(
      <TaskMessage
        task={interimTask}
        busy={false}
        pending={null}
        save={vi.fn(async () => 'acknowledged' as const)}
        read={vi.fn()}
      />,
    );
    const interim = document.querySelector<HTMLElement>('[data-slot="interim-prose"]')!;
    expect(interim).toHaveTextContent('过程提到 未展开 与 说明。');
    expect(interim.textContent).not.toContain('来源未核实');
    expect(within(interim).getByRole('link', { name: '说明' })).toHaveAttribute('href', '/documents/doc-5');

    // StandaloneMessageRow also supports canonical chips and quietly degrades invalid ones
    const standalone: ConversationMessage = {
      id: 'msg-standalone',
      conversationId: 'conv-ref-1',
      role: 'assistant',
      kind: 'status_reply',
      content: '查看 [复盘](dontskb-ref:doc:doc-8) 与 [未核实](dontskb-ref:o42)。',
      references: [],
      createdAt: now,
    };
    const onOpenWorkRef = vi.fn();
    render(<StandaloneMessageRow message={standalone} onOpenWorkRef={onOpenWorkRef} />);
    const standaloneBtn = screen.getByRole('button', { name: '复盘' });
    fireEvent.click(standaloneBtn);
    expect(onOpenWorkRef).toHaveBeenCalledWith({ refType: 'document', documentId: 'doc-8', revision: 0 });
    expect(screen.queryByText(/来源未核实/)).not.toBeInTheDocument();
  });
});

describe('De-ledgered TaskFiles deliverable area', () => {
  it('renders clean primary artifact card without ledger noise and routes auto_scan verification PNGs to quiet workspace entry', () => {
    const onOpenWorkspaceOutput = vi.fn();
    const onOpenWorkspaceFiles = vi.fn();
    const onModifyOutput = vi.fn();
    const htmlOutput = {
      id: 'out-html',
      relativePath: 'outputs/architecture_walkthrough.html',
      workspacePath: '/home/user/workspace/outputs/architecture_walkthrough.html',
      fileName: 'architecture_walkthrough.html',
      role: 'output' as const,
      contentType: 'text/html',
      size: 62_464,
      sha256: 'a'.repeat(64),
      assetId: 'asset-html',
      sourceKind: 'explicit' as const,
      version: 4,
      createdAt: now,
      updatedAt: now,
    };
    const verifyPngs = Array.from({ length: 5 }, (_, idx) => ({
      id: `out-png-${idx + 1}`,
      relativePath: `outputs/verify_${idx + 1}.png`,
      workspacePath: `/home/user/workspace/outputs/verify_${idx + 1}.png`,
      fileName: `verify_${idx + 1}.png`,
      role: 'output' as const,
      contentType: 'image/png',
      size: 20_480,
      sha256: String(idx + 1).repeat(64),
      assetId: `asset-png-${idx + 1}`,
      sourceKind: 'auto_scan' as const,
      version: 1,
      createdAt: now,
      updatedAt: now,
    }));

    render(
      <TaskMessage
        task={makeTask({
          answer: '已完成 [architecture_walkthrough.html](dontskb-ref:output:task-ref-1/out-html)。',
          workspaceOutputs: [htmlOutput, ...verifyPngs],
          deliveries: [
            {
              deliveryId: 'del-1',
              kind: 'output',
              label: 'architecture_walkthrough.html',
              required: true,
              status: 'delivered',
              ref: {
                refType: 'output',
                sourceTaskId: 'task-ref-1',
                outputId: 'out-html',
                version: 4,
                sha256: 'a'.repeat(64),
                relativePath: 'outputs/architecture_walkthrough.html',
              },
            },
          ],
        })}
        busy={false}
        pending={null}
        save={vi.fn(async () => 'acknowledged' as const)}
        read={vi.fn()}
        onOpenWorkspaceOutput={onOpenWorkspaceOutput}
        onOpenWorkspaceFiles={onOpenWorkspaceFiles}
        onModifyOutput={onModifyOutput}
      />,
    );

    const section = screen.getByRole('region', { name: '任务产物' });
    const cards = section.querySelectorAll('[data-slot="artifact-entry-card"]');
    expect(cards).toHaveLength(1);

    const mainCard = within(section).getByRole('button', { name: /architecture_walkthrough\.html/ });
    expect(mainCard).toHaveTextContent('architecture_walkthrough.html');
    expect(mainCard).toHaveTextContent('HTML 交互页');
    // De-ledgered: no "已交付", no byte size, no "v4", no ellipsis dropdown menu
    expect(mainCard).not.toHaveTextContent('已交付');
    expect(mainCard).not.toHaveTextContent('61 KB');
    expect(mainCard).not.toHaveTextContent('v4');
    expect(within(section).queryByRole('button', { name: /文件操作/ })).not.toBeInTheDocument();
    expect(within(section).queryByRole('button', { name: /任务文件/ })).not.toBeInTheDocument();

    // Quiet secondary workspace files entry routes directly to workspace Files tab when callback provided
    const filesTrigger = within(section).getByRole('button', { name: '工作区文件 (5)' });
    expect(filesTrigger).toHaveAttribute('data-slot', 'workspace-files-trigger');
    fireEvent.click(filesTrigger);
    expect(onOpenWorkspaceFiles).toHaveBeenCalledTimes(1);

    fireEvent.click(mainCard);
    expect(onOpenWorkspaceOutput).toHaveBeenCalledWith({
      kind: 'output',
      taskId: 'task-ref-1',
      id: 'out-html',
      version: 4,
      sha256: 'a'.repeat(64),
    });
  });

  it('expands compact secondary file rows inline when onOpenWorkspaceFiles is not provided and opens via onOpenWorkspaceFile', () => {
    const onOpenWorkspaceFile = vi.fn();
    const htmlOutput = {
      id: 'out-html',
      relativePath: 'outputs/summary.html',
      workspacePath: '/home/user/workspace/outputs/summary.html',
      fileName: 'summary.html',
      role: 'output' as const,
      contentType: 'text/html',
      size: 1024,
      sha256: 'a'.repeat(64),
      assetId: 'asset-html',
      sourceKind: 'explicit' as const,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    const autoPng = {
      id: 'out-png',
      relativePath: 'outputs/check.png',
      workspacePath: '/home/user/workspace/outputs/check.png',
      fileName: 'check.png',
      role: 'output' as const,
      contentType: 'image/png',
      size: 2048,
      sha256: 'b'.repeat(64),
      assetId: 'asset-png',
      sourceKind: 'auto_scan' as const,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };

    render(
      <TaskMessage
        task={makeTask({ workspaceOutputs: [htmlOutput, autoPng] })}
        busy={false}
        pending={null}
        save={vi.fn(async () => 'acknowledged' as const)}
        read={vi.fn()}
        onOpenWorkspaceFile={onOpenWorkspaceFile}
      />,
    );

    const section = screen.getByRole('region', { name: '任务产物' });
    const trigger = within(section).getByRole('button', { name: '工作区文件 (1)' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(within(section).queryByRole('button', { name: 'check.png' })).not.toBeInTheDocument();

    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(within(section).getByRole('button', { name: 'check.png' }));
    expect(onOpenWorkspaceFile).toHaveBeenCalledWith('outputs/check.png');
  });
});
