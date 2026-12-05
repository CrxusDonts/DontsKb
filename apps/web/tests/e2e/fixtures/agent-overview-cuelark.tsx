import type { BackendComponents } from '@dontskb/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ReviewHost } from '../../../src/features/personal-agent/approval/review-host';
import { TooltipProvider } from '../../../src/features/personal-agent/cuelark/tooltip';
import { DelegatedTaskList } from '../../../src/features/personal-agent/messages/delegated-task-list';
import type { AgentDelegatedTaskDetail } from '../../../src/features/personal-agent/messages/delegated-task-meta';
import type { ExecutionApi, ExecutionItem } from '../../../src/features/personal-agent/messages/execution-item';
import { AgentOverviewHub } from '../../../src/features/personal-agent/overview/agent-overview-hub';
import { buildConversationOverview } from '../../../src/features/personal-agent/overview/overview-summary';
import type { PersonalAgentApi } from '../../../src/features/personal-agent/personal-agent-api';
import { CheckpointGroup } from '../../../src/features/personal-agent/proposals/checkpoint-group';
import type { PersonalTask, WorkRefSummary } from '../../../src/features/personal-agent/runtime/task-stream';
import { WorkspacePane } from '../../../src/features/personal-agent/workspace/workspace-pane';
import { buildWorkspaceTaskData } from '../../../src/features/personal-agent/workspace/workspace-state';
import type { WorkspaceSelection, WorkspaceTab } from '../../../src/features/personal-agent/workspace/workspace-types';
import '../../../src/styles/tailwind.css';
import '../../../src/styles/base.css';

type Proposal = BackendComponents['schemas']['AgentProposal'];

const params = new URLSearchParams(location.search);
const theme = params.get('theme') === 'dark' ? 'dark' : 'light';
const mode = (params.get('mode') as 'desktop' | 'mobile' | 'companion' | null) ?? 'desktop';
const initialWorkspaceOpen = params.get('workspace') === 'open';
const initialTab = (params.get('tab') as WorkspaceTab | null) ?? 'trace';

document.documentElement.dataset.theme = theme;

const localIso = (hh: number, mm: number) => new Date(2026, 11, 5, hh, mm, 0).toISOString();
const BASE_MS = Date.now() - 248_600;
const isoAt = (offsetSec: number) => new Date(BASE_MS + Math.round(offsetSec * 1000)).toISOString();

function makeAutoEdit(
  id: string,
  docId: string,
  baseRevision: number,
  hh: number,
  mm: number,
  summary: string,
): Proposal {
  return {
    id,
    taskId: 'task-main',
    kind: 'document_edit',
    targetId: docId,
    baseRevision,
    goalRevision: 1,
    summary,
    digest: `digest-${id}`,
    status: 'applied',
    autoApproved: true,
    updatedAt: localIso(hh, mm),
    expiresAt: '2099-01-01T00:00:00Z',
    receipt: {
      action: 'document_edit',
      targetId: docId,
      operationId: `op-${id}`,
      revision: baseRevision + 1,
      resultHash: `hash-${id}`,
      changedBlockIds: ['b1'],
    },
  };
}

const autoProposals: Proposal[] = [
  makeAutoEdit('p1', 'doc-pi', 1, 16, 21, '优化导语节奏与核心问题陈述'),
  makeAutoEdit('p2', 'doc-pi', 2, 16, 22, '精简第 2 节高频 AI 连接词'),
  makeAutoEdit('p3', 'doc-loop', 1, 16, 23, '补全上下文压缩边界代码示例'),
  makeAutoEdit('p4', 'doc-loop', 2, 16, 24, '统一协议字段名称与 OpenAPI 定义'),
  makeAutoEdit('p5', 'doc-loop', 3, 16, 26, '润色结尾收束段并补充交叉引用'),
];

const references: WorkRefSummary[] = [
  {
    ref: { refType: 'document', documentId: 'doc-pi', revision: 3 },
    title: '读懂 Pi AI：一套接口怎么接住多家模型',
    goalRevision: 1,
  },
  {
    ref: { refType: 'document', documentId: 'doc-loop', revision: 4 },
    title: '展开一次编码循环：从工具调用到上下文压缩',
    goalRevision: 1,
  },
];

const delegatedTasks: NonNullable<PersonalTask['delegatedTasks']> = [
  {
    id: 'child-1',
    role: '读者视角毒舌审阅',
    goal: '以第一次接触 Pi 但写过 LLM 工具调用的后端工程师视角逐段审阅两篇长文（materialId: dd9e9a68-bee3-47a3-ab58-091fa548f7a3）',
    status: 'succeeded',
    summary: '已完成 2 篇文稿逐段读者视角批注，标记 4 处衔接生硬段落并生成改写建议。',
    iterationCount: 4,
    maxIterations: 8,
    toolCallCount: 6,
    durationMs: 216_300,
    traceVersion: 3,
    startedAt: isoAt(5),
    finishedAt: isoAt(221.3),
  },
  {
    id: 'child-2',
    role: '结构与去AI味复审',
    goal: '比对第 3 节「上下文压缩边界」的过渡句式与高频 AI 连接词并提出重构建议',
    status: 'running',
    currentActivity: '正在比对第 3 节「上下文压缩边界」的过渡句式与高频 AI 连接词…',
    iterationCount: 2,
    maxIterations: 8,
    toolCallCount: 3,
    traceVersion: 2,
    startedAt: isoAt(200),
  },
  {
    id: 'child-3',
    role: '协议字段一致性核对',
    goal: '核对 OpenAPI v1 契约中 AgentExecutionItem 与 AgentDelegatedTask 所有枚举值一致性',
    status: 'failed',
    errorCode: 'timeout',
    errorMessage: '执行达到 180 秒上限，已保留前 2 份冻结材料',
    iterationCount: 3,
    maxIterations: 8,
    toolCallCount: 4,
    durationMs: 180_000,
    traceVersion: 2,
    startedAt: isoAt(6),
    finishedAt: isoAt(186),
  },
  {
    id: 'child-4',
    role: '历史版本对照',
    goal: '检查第 01 篇和第 02 篇之间的术语衔接',
    status: 'cancelled',
    errorMessage: '已手动停止该子任务',
    durationMs: 12_000,
    traceVersion: 1,
    startedAt: isoAt(8),
    finishedAt: isoAt(20),
  },
];

const mainTask: PersonalTask = {
  id: 'task-main',
  conversationId: 'conv-fixture',
  goal: '并行派发子智能体从读者视角、去 AI 味和协议字段一致性交叉审阅两篇文稿并自动修订',
  goalRevision: 1,
  status: 'completed',
  modelId: 'gemini-4-neon',
  modelRequests: 6,
  toolCalls: 14,
  activeMillis: 248_600,
  historyTurns: 3,
  historyOmitted: 0,
  createdAt: isoAt(0),
  updatedAt: isoAt(248.6),
  authorization: 1,
  materials: [
    {
      id: 'mat-1',
      documentId: 'doc-pi',
      captureId: null,
      externalSource: null,
      title: '读懂 Pi AI',
      revision: 2,
      sha256: 'a'.repeat(64),
      characters: 6200,
      readCharacters: 6200,
      byteSize: 18_400,
    },
    {
      id: 'mat-2',
      documentId: 'doc-loop',
      captureId: null,
      externalSource: null,
      title: '展开一次编码循环',
      revision: 3,
      sha256: 'b'.repeat(64),
      characters: 7800,
      readCharacters: 7800,
      byteSize: 22_100,
    },
  ],
  proposals: autoProposals,
  deliveries: [],
  delegatedTasks,
  workspaceOutputs: [
    {
      id: 'out-1',
      relativePath: 'outputs/review-summary.md',
      workspacePath: '/home/user/workspace/outputs/review-summary.md',
      fileName: 'review-summary.md',
      role: 'output',
      contentType: 'text/markdown',
      size: 4096,
      sha256: 'c'.repeat(64),
      assetId: 'asset-out-1',
      sourceKind: 'explicit',
      version: 1,
      createdAt: '2026-12-05T10:03:50Z',
      updatedAt: '2026-12-05T10:03:50Z',
    },
  ],
  sandbox: {
    status: 'idle',
    executionStatus: 'succeeded',
    outcome: null,
    resumable: true,
    allowInternet: false,
    deadline: null,
  },
  sandboxCommands: [
    {
      callId: 'cmd-1',
      command: 'python3 scripts/check_terminology.py',
      state: 'succeeded',
      exitCode: 0,
      stdout: 'Checked 2 articles, 0 broken refs\n',
      stderr: '',
      truncated: false,
      durationMs: 420,
      startedAt: isoAt(3),
      finishedAt: isoAt(3.42),
    },
  ],
  executionUsage: {
    modelCharges: 6,
    modelAttempts: 6,
    toolCharges: 14,
    toolAttempts: 14,
    inputTokens: 32_400,
    outputTokensUsed: 10_400,
    outputTokensReserved: 12_000,
    outputUsageUnknownAttempts: 0,
  },
};

const fixtureExecutionItems: ExecutionItem[] = [
  {
    id: 'exec-read-1',
    taskId: 'task-main',
    callId: 'call-read-1',
    kind: 'tool',
    name: 'read_document',
    displayLabel: '读取《读懂 Pi AI》',
    status: 'completed',
    preview: 'documentId: doc-pi',
    outputPreview: '已读取 6,200 字',
    durationMillis: 1200,
    startedAt: isoAt(1),
    finishedAt: isoAt(2.2),
    revision: 1,
    workspacePath: 'outputs/review-summary.md',
  },
  {
    id: 'exec-delegate',
    taskId: 'task-main',
    callId: 'call-delegate',
    kind: 'tool',
    name: 'delegate_tasks',
    displayLabel: '并行分派 4 个子智能体',
    status: 'completed',
    preview: 'readers / style / schema / history',
    outputPreview: '2 已完成 · 1 超时 · 1 已取消',
    durationMillis: 216_500,
    startedAt: isoAt(4.5),
    finishedAt: isoAt(221.5),
    revision: 1,
  },
  {
    id: 'exec-final-llm',
    taskId: 'task-main',
    callId: 'call-llm',
    kind: 'message',
    name: 'assistant',
    status: 'completed',
    preview: '合并修订与变更摘要',
    outputPreview: '已完成 5 处自动编辑并汇总审阅结论',
    durationMillis: 24_100,
    startedAt: isoAt(224),
    finishedAt: isoAt(248.1),
    revision: 1,
  },
];

const executionApi: ExecutionApi = {
  executionItems: async () => ({ items: fixtureExecutionItems }),
  executionItem: async (_taskId, itemId) => ({
    item: fixtureExecutionItems.find(i => i.id === itemId) ?? fixtureExecutionItems[0]!,
    input: JSON.stringify({ documentId: 'doc-pi', mode: 'full' }, null, 2),
    output: JSON.stringify({ status: 'ok', chars: 6200 }, null, 2),
    inputTruncated: false,
    outputTruncated: false,
  }),
};

const readDelegatedTaskDetail = async (_taskId: string, childId: string): Promise<AgentDelegatedTaskDetail> => {
  const child = delegatedTasks.find(t => t.id === childId) ?? delegatedTasks[0]!;
  return {
    task: child,
    context: '交叉审阅上下文背景说明',
    fullOutput: '## 读者视角审阅结论\n\n已完成逐段复审，输出 4 处结构改写建议。',
    steps: [
      {
        id: `${childId}-s1`,
        stepNo: 1,
        kind: 'tool_call',
        status: 'completed',
        title: 'read_document',
        detailSummary: '读取目标文稿全文',
        durationMs: 1200,
        startedAt: isoAt(7),
        finishedAt: isoAt(8.2),
      },
      {
        id: `${childId}-s2`,
        stepNo: 2,
        kind: 'thinking',
        status: 'completed',
        title: 'LLM 审阅推理',
        detailSummary: '分析衔接段落与代码一致性',
        durationMs: 94_500,
        startedAt: isoAt(10),
        finishedAt: isoAt(104.5),
      },
      {
        id: `${childId}-s3`,
        stepNo: 3,
        kind: 'tool_call',
        status: 'completed',
        title: 'patch_blocks',
        detailSummary: '准备块级修订建议',
        durationMs: 2800,
        startedAt: isoAt(106),
        finishedAt: isoAt(108.8),
      },
      {
        id: `${childId}-s4`,
        stepNo: 4,
        kind: 'thinking',
        status: 'completed',
        title: 'LLM 复核润色',
        detailSummary: '复核去 AI 味效果',
        durationMs: 110_000,
        startedAt: isoAt(110),
        finishedAt: isoAt(220),
      },
    ],
    materials: [],
  };
};

const proposalApi = {
  proposal: async (id: string) => {
    const matched = autoProposals.find(p => p.id === id) ?? autoProposals[4]!;
    const title =
      matched.targetId === 'doc-pi'
        ? '读懂 Pi AI：一套接口怎么接住多家模型'
        : '展开一次编码循环：从工具调用到上下文压缩';
    return {
      proposal: matched,
      beforeTitle: title,
      beforeMarkdown: '原文段落内容。',
      afterTitle: title,
      afterMarkdown: '润色与交叉核对后的新版正文段落内容。',
      beforeContent: null,
      afterContent: null,
      changedBlockIds: ['b1'],
      warnings: [],
      artifacts: [],
      userInput: null,
    };
  },
  restoreDocumentVersion: async () => ({ id: 'doc-loop', revision: 5 }),
} as unknown as PersonalAgentApi;

function FixtureApp() {
  const [workspaceOpen, setWorkspaceOpen] = useState(initialWorkspaceOpen);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(initialTab);
  const [selection, setSelection] = useState<WorkspaceSelection | null>(null);
  const [activeReviewProposalId, setActiveReviewProposalId] = useState<string | null>(null);
  const [reviewPortalTarget, setReviewPortalTarget] = useState<HTMLDivElement | null>(null);

  const summary = useMemo(
    () =>
      buildConversationOverview({
        tasks: [mainTask],
        cachedWorkspaceDetails: {},
        approvalMode: 'bypass',
        schedulesCount: 2,
      }),
    [],
  );

  const workspaceTask = useMemo(() => buildWorkspaceTaskData(mainTask), []);

  const isMobile = mode === 'mobile';
  const isCompanion = mode === 'companion';

  return (
    <TooltipProvider>
      <div
        className={
          isCompanion
            ? 'kb-atmosphere cuelark-agent flex h-dvh w-[340px] flex-col overflow-hidden border-r-[0.5px] border-kb-hairline text-kb-ink'
            : 'kb-atmosphere cuelark-agent flex h-dvh w-full flex-col overflow-hidden text-kb-ink'
        }
        data-variant="quiet"
      >
        <header className="flex h-[48px] shrink-0 items-center justify-between gap-2 border-b-[0.5px] border-kb-hairline px-3 sm:px-4">
          <h1 className="m-0 min-w-0 truncate text-[15px] font-semibold text-kb-ink">多Agent测试</h1>
          <AgentOverviewHub
            summary={summary}
            workspaceOpen={workspaceOpen}
            compact={isMobile}
            companion={isCompanion}
            activeSubagent={
              selection?.kind === 'subagent' ? { taskId: selection.taskId, childId: selection.childId } : null
            }
            onOpenReview={target => {
              setActiveTab('outputs');
              setActiveReviewProposalId(target.proposalId);
              setWorkspaceOpen(true);
            }}
            onOpenOutputsOrFiles={target => {
              setActiveReviewProposalId(null);
              setActiveTab(target.kind === 'open-outputs' ? 'outputs' : 'files');
              setWorkspaceOpen(true);
            }}
            onOpenTerminal={() => {
              setActiveReviewProposalId(null);
              setActiveTab('terminal');
              setWorkspaceOpen(true);
            }}
            onOpenTrace={() => {
              setActiveReviewProposalId(null);
              setActiveTab('trace');
              setWorkspaceOpen(true);
            }}
            onOpenSubagent={(taskId, childId) => {
              setActiveReviewProposalId(null);
              setSelection({ kind: 'subagent', taskId, childId });
              setActiveTab('subagents');
              setWorkspaceOpen(true);
            }}
            onOpenSkills={() => {}}
            onOpenConnections={() => {}}
            onOpenSchedules={() => {}}
            onOpenSettings={() => {}}
            onCloseWorkspace={() => setWorkspaceOpen(false)}
          />
        </header>

        <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
          <main className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto px-4 py-5 sm:px-6">
            <ReviewHost
              externalHost={
                !isCompanion
                  ? {
                      target: reviewPortalTarget,
                      onOpen: id => {
                        setActiveTab('outputs');
                        setActiveReviewProposalId(id);
                        setWorkspaceOpen(true);
                      },
                      onClose: () => setActiveReviewProposalId(null),
                    }
                  : undefined
              }
            >
              <div className="mx-auto grid w-full min-w-0 max-w-[660px] grid-cols-1 gap-4">
                <p className="m-0 text-[15px] leading-[1.8] text-kb-ink">
                  已完成《读懂 Pi AI》与《展开一次编码循环》两篇文稿的交叉核对与润色，并并行派发子智能体进行读者手感与去
                  AI 味复审。你可以随时展开下方的编辑记录或通过右上角概览查看完整变更与执行轨迹。
                </p>

                <CheckpointGroup
                  proposals={autoProposals}
                  references={references}
                  api={proposalApi}
                  scope="fixture"
                  refresh={() => {}}
                />

                <DelegatedTaskList
                  taskId="task-main"
                  tasks={delegatedTasks}
                  activeChildId={selection?.kind === 'subagent' ? selection.childId : null}
                  onOpenDelegatedTask={
                    !isCompanion
                      ? (taskId, childId) => {
                          setActiveReviewProposalId(null);
                          setSelection({ kind: 'subagent', taskId, childId });
                          setActiveTab('subagents');
                          setWorkspaceOpen(true);
                        }
                      : undefined
                  }
                />
              </div>
            </ReviewHost>
          </main>

          {workspaceOpen && !isMobile && !isCompanion && (
            <aside className="flex h-full w-[540px] shrink-0 p-2 pl-0">
              <WorkspacePane
                tasks={[workspaceTask]}
                selectedTaskId="task-main"
                onSelectTask={() => {}}
                activeTab={activeTab}
                onTabChange={setActiveTab}
                selection={selection}
                onSelectItem={setSelection}
                activeReviewProposalId={activeReviewProposalId}
                reviewPortalRef={setReviewPortalTarget}
                onOpenProposalReview={id => {
                  setActiveTab('outputs');
                  setActiveReviewProposalId(id);
                }}
                onClose={() => setWorkspaceOpen(false)}
                approvalMode="bypass"
                approvalScope="fixture"
                executionApi={executionApi}
                readDelegatedTaskDetail={readDelegatedTaskDetail}
              />
            </aside>
          )}
        </div>
      </div>
    </TooltipProvider>
  );
}

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={new QueryClient()}>
    <FixtureApp />
  </QueryClientProvider>,
);
