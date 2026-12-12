import type { BackendComponents } from '@dontskb/api-client';
import { Badge } from '@dontskb/ui/kit/badge';
import { IconButton } from '@dontskb/ui/kit/button';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Check, Ellipsis, Maximize2, PanelRight, Sparkles, Star } from 'lucide-react';
import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { TooltipProvider } from '../../../src/features/personal-agent/cuelark/tooltip';
import type { ExecutionItem } from '../../../src/features/personal-agent/messages/execution-item';
import { TaskRow } from '../../../src/features/personal-agent/messages/task-row';
import type { PersonalAgentApi } from '../../../src/features/personal-agent/personal-agent-api';
import type {
  ConversationMessage,
  PersonalTask,
  WorkRefSummary,
} from '../../../src/features/personal-agent/runtime/task-stream';
import type { Schedule } from '../../../src/features/personal-agent/schedules/use-conversation-schedules';
import { WorkspacePane } from '../../../src/features/personal-agent/workspace/workspace-pane';
import { buildWorkspaceTaskData } from '../../../src/features/personal-agent/workspace/workspace-state';
import type { WorkspaceSelection, WorkspaceTab } from '../../../src/features/personal-agent/workspace/workspace-types';
import { TopBar } from '../../../src/features/shell/top-bar';
import '../../../src/styles/tailwind.css';
import '../../../src/styles/base.css';
import '../../../src/features/editor/editor-prosemirror.css';

type Proposal = BackendComponents['schemas']['AgentProposal'];
type ProposalDetail = BackendComponents['schemas']['AgentProposalDetail'];
type Output = BackendComponents['schemas']['AgentWorkspaceOutput'];

const params = new URLSearchParams(location.search);
const theme = params.get('theme') === 'light' ? 'light' : 'dark';
const compact = params.get('compact') === '1';
const view = params.get('view') === 'editor' ? 'editor' : 'agent';
document.documentElement.dataset.theme = theme;

const BASE_MS = Date.now() - 60_000;
const isoAt = (offsetSec: number) => new Date(BASE_MS + Math.round(offsetSec * 1000)).toISOString();

function makeOutputs(taskId: string, count: number): Output[] {
  return Array.from({ length: count }, (_, idx) => {
    const isPng = idx < Math.ceil(count / 2);
    const fileName = isPng ? `embodied-chart-${idx + 1}.png` : `embodied-card-${idx + 1}.html`;
    return {
      id: `${taskId}-out-${idx + 1}`,
      taskId,
      assetId: `asset-${taskId}-${idx + 1}`,
      fileName,
      relativePath: `outputs/${fileName}`,
      workspacePath: `/workspace/outputs/${fileName}`,
      role: 'output',
      sourceKind: 'explicit',
      contentType: isPng ? 'image/png' : 'text/html',
      size: 24_000 + idx * 1_500,
      sha256: `sha-${taskId}-${idx + 1}`,
      version: 1,
      createdAt: isoAt(idx),
      updatedAt: isoAt(idx),
    } as unknown as Output;
  });
}

const pendingUserInputProposal: Proposal = {
  id: 'prop-ask-pending',
  taskId: 't-wait',
  kind: 'user_input',
  targetId: 't-wait',
  baseRevision: 0,
  goalRevision: 1,
  summary: '向用户确认：确认文章写入方式',
  digest: 'digest-pending',
  status: 'pending',
  updatedAt: isoAt(5),
  expiresAt: '2099-01-01T00:00:00Z',
};

const repliedUserInputProposal: Proposal = {
  id: 'prop-ask-replied',
  taskId: 't-replied',
  kind: 'user_input',
  targetId: 't-replied',
  baseRevision: 0,
  goalRevision: 1,
  summary: '向用户确认：确认文章写入方式',
  digest: 'digest-replied',
  status: 'applied',
  updatedAt: isoAt(10),
  expiresAt: '2099-01-01T00:00:00Z',
};

const autoEdit1: Proposal = {
  id: 'prop-auto-1',
  taskId: 't-blocked',
  kind: 'document_edit',
  targetId: 'doc-1',
  baseRevision: 1,
  goalRevision: 1,
  summary: '补全架构分层导语',
  digest: 'd-auto-1',
  status: 'applied',
  autoApproved: true,
  updatedAt: isoAt(14),
  expiresAt: '2099-01-01T00:00:00Z',
  receipt: {
    action: 'document_edit',
    targetId: 'doc-1',
    operationId: 'op-1',
    revision: 2,
    resultHash: 'h1',
    changedBlockIds: ['b1'],
  },
};

const autoEdit2: Proposal = {
  id: 'prop-auto-2',
  taskId: 't-blocked',
  kind: 'document_edit',
  targetId: 'doc-1',
  baseRevision: 2,
  goalRevision: 1,
  summary: '插入具身控制思维导图',
  digest: 'd-auto-2',
  status: 'applied',
  autoApproved: true,
  updatedAt: isoAt(16),
  expiresAt: '2099-01-01T00:00:00Z',
  receipt: {
    action: 'document_edit',
    targetId: 'doc-1',
    operationId: 'op-2',
    revision: 3,
    resultHash: 'h2',
    changedBlockIds: ['b2'],
  },
};

const singleAutoEdit: Proposal = {
  id: 'prop-single-ckpt',
  taskId: 't-proposals',
  kind: 'document_edit',
  targetId: 'doc-1',
  baseRevision: 3,
  goalRevision: 1,
  summary: '统一小节标题编号',
  digest: 'd-single',
  status: 'applied',
  autoApproved: true,
  updatedAt: isoAt(20),
  expiresAt: '2099-01-01T00:00:00Z',
  receipt: {
    action: 'document_edit',
    targetId: 'doc-1',
    operationId: 'op-single',
    revision: 4,
    resultHash: 'hs',
    changedBlockIds: ['b3'],
  },
};

const pendingDocEditProposal: Proposal = {
  id: 'prop-doc-pending',
  taskId: 't-proposals',
  kind: 'document_edit',
  targetId: 'doc-1',
  baseRevision: 4,
  goalRevision: 1,
  summary: '在「硬件瓶颈」章节补充带宽对比表格与两张示意图',
  digest: 'd-doc-pending',
  status: 'pending',
  updatedAt: isoAt(22),
  expiresAt: '2099-01-01T00:00:00Z',
};

const appliedDocCreateProposal: Proposal = {
  id: 'prop-doc-created',
  taskId: 't-proposals',
  kind: 'document_create',
  targetId: 'doc-2',
  baseRevision: 0,
  goalRevision: 1,
  summary: '新建《外行看具身智能：从控制分层到端侧瓶颈（修订版）》',
  digest: 'd-doc-created',
  status: 'applied',
  updatedAt: isoAt(24),
  expiresAt: '2099-01-01T00:00:00Z',
  receipt: {
    action: 'document_create',
    targetId: 'doc-2',
    operationId: 'op-create',
    revision: 1,
    resultHash: 'hc',
    changedBlockIds: ['b4'],
  },
};

const pendingMcpActionProposal: Proposal = {
  id: 'prop-mcp-action',
  taskId: 't-mcp-schedule',
  kind: 'mcp_action',
  targetId: 'conn-gh',
  baseRevision: 0,
  goalRevision: 1,
  summary: '在 donts/DontsKb 创建 Issue',
  digest: 'd-mcp',
  status: 'pending',
  updatedAt: isoAt(26),
  expiresAt: '2099-01-01T00:00:00Z',
};

const askQuestions: NonNullable<ProposalDetail['userInput']>['questions'] = [
  {
    id: 'q1',
    prompt: '请选择是否要将内容写入知识库文章，以及写入方式：',
    selectionMode: 'single',
    required: true,
    allowCustomInput: true,
    customInputPlaceholder: null,
    options: [
      {
        id: 'update',
        label: '更新已有同名文章（推荐）',
        description: '用最新重写的正文替换现有内容，同时嵌入两张配图与原始来源链接',
        recommended: true,
      },
      {
        id: 'append',
        label: '保留现有正文，仅补入两张配图与来源链接',
        description: '保留现有文章文字不动，只补充配图与引用链接',
        recommended: false,
      },
      {
        id: 'new',
        label: '另建一篇新文章',
        description: '不改动现有文章，将新版正文和配图另存为一篇新文章',
        recommended: false,
      },
      {
        id: 'none',
        label: '暂不写入文章',
        description: '仅确认状态，目前不需要修改或新建知识库文章',
        recommended: false,
      },
    ],
  },
];

const proposalDetails: Record<string, ProposalDetail> = {
  'prop-ask-pending': {
    proposal: pendingUserInputProposal,
    beforeTitle: '',
    afterTitle: '',
    beforeMarkdown: '',
    afterMarkdown: '',
    beforeContent: null,
    afterContent: null,
    changedBlockIds: [],
    artifacts: [],
    warnings: [],
    userInput: {
      title: '确认文章写入方式',
      context:
        '上一轮我只在聊天中输出了正文，并把两张配图发布到了右侧工作台「产物」，尚未写入知识库。\n另外我检索到你的知识库里已存在一篇同名文章《外行看具身智能》（第 1 版）。',
      questions: askQuestions,
      response: null,
    },
  },
  'prop-ask-replied': {
    proposal: repliedUserInputProposal,
    beforeTitle: '',
    afterTitle: '',
    beforeMarkdown: '',
    afterMarkdown: '',
    beforeContent: null,
    afterContent: null,
    changedBlockIds: [],
    artifacts: [],
    warnings: [],
    userInput: {
      title: '确认文章写入方式',
      context: null,
      questions: askQuestions,
      response: {
        skipped: false,
        answers: [{ questionId: 'q1', selectedOptionIds: ['new'], customText: null }],
        respondedAt: isoAt(11),
      },
    },
  },
  'prop-doc-pending': {
    proposal: pendingDocEditProposal,
    beforeTitle: '外行看具身智能：从控制分层到端侧瓶颈',
    afterTitle: '外行看具身智能：从控制分层到端侧瓶颈',
    beforeMarkdown: '## 硬件瓶颈\n\n端侧算力受功耗约束。',
    afterMarkdown: '## 硬件瓶颈\n\n端侧算力与显存带宽同时受功耗与散热约束，需要控制分层协作。',
    beforeContent: null,
    afterContent: null,
    changedBlockIds: ['b-hw'],
    artifacts: [],
    warnings: [],
    userInput: null,
  },
  'prop-doc-created': {
    proposal: appliedDocCreateProposal,
    beforeTitle: '',
    afterTitle: '外行看具身智能：从控制分层到端侧瓶颈（修订版）',
    beforeMarkdown: '',
    afterMarkdown: '# 外行看具身智能（修订版）\n\n已整合两张示意图与核心论文链接。',
    beforeContent: null,
    afterContent: null,
    changedBlockIds: ['b4'],
    artifacts: [],
    warnings: [],
    userInput: null,
  },
  'prop-mcp-action': {
    proposal: pendingMcpActionProposal,
    beforeTitle: 'GitHub / create_issue',
    afterTitle: 'GitHub / create_issue',
    beforeMarkdown: '风险：content\n将把整理好的 UI 审计问题同步为 GitHub Issue，便于追踪。',
    afterMarkdown: JSON.stringify({
      owner: 'donts',
      repo: 'DontsKb',
      title: '统一 Agent 对话消息与卡片对齐规范',
      labels: ['ui', 'agent'],
    }),
    beforeContent: null,
    afterContent: null,
    changedBlockIds: [],
    artifacts: [],
    warnings: [],
    userInput: null,
    mcpAction: {
      connectionName: 'GitHub',
      tool: 'create_issue',
      risk: 'content',
      arguments: {
        owner: 'donts',
        repo: 'DontsKb',
        title: '统一 Agent 对话消息与卡片对齐规范',
        labels: ['ui', 'agent'],
      },
    },
  },
};

const executionItemsByTask: Record<string, { items: ExecutionItem[]; nextCursor?: string }> = {
  't-idle': { items: [] },
  't-active-steps': {
    items: [
      {
        id: 's-2',
        taskId: 't-active-steps',
        callId: 'c-2',
        kind: 'tool',
        name: 'search_knowledge',
        status: 'running',
        preview: '思维导图写作工作流',
        outputPreview: '',
        startedAt: isoAt(1),
        durationMillis: 0,
        revision: 1,
      },
      {
        id: 's-1',
        taskId: 't-active-steps',
        callId: 'c-1',
        kind: 'tool',
        name: 'get_document_capabilities',
        status: 'completed',
        preview: 'media, rich_blocks',
        outputPreview: '支持媒体与导图块',
        startedAt: isoAt(0),
        durationMillis: 300,
        revision: 1,
      },
    ],
  },
  't-wait': { items: [] },
  't-replied': { items: [] },
  't-complete': {
    nextCursor: 'earlier-page',
    items: [
      {
        id: 'c-4',
        taskId: 't-complete',
        callId: 'cc-4',
        kind: 'tool',
        name: 'prepare_document_create',
        status: 'completed',
        preview: '起草文章大纲与思维导图',
        outputPreview: '已生成候选草稿',
        startedAt: isoAt(2.3),
        durationMillis: 3900,
        revision: 1,
      },
      {
        id: 'c-3',
        taskId: 't-complete',
        callId: 'cc-3',
        kind: 'tool',
        name: 'read_document',
        status: 'completed',
        preview: '《写作工作流笔记》',
        outputPreview: '',
        startedAt: isoAt(1.8),
        durationMillis: 500,
        revision: 1,
      },
      {
        id: 'c-2',
        taskId: 't-complete',
        callId: 'cc-2',
        kind: 'tool',
        name: 'read_document',
        status: 'completed',
        preview: '《信息架构原则》',
        outputPreview: '',
        startedAt: isoAt(1.4),
        durationMillis: 400,
        revision: 1,
      },
      {
        id: 'c-1',
        taskId: 't-complete',
        callId: 'cc-1',
        kind: 'tool',
        name: 'get_document_capabilities',
        status: 'completed',
        preview: 'media',
        outputPreview: '',
        startedAt: isoAt(0),
        durationMillis: 300,
        revision: 1,
      },
    ],
  },
  't-direct': { items: [] },
  't-blocked': { items: [] },
  't-proposals': { items: [] },
  't-mcp-schedule': { items: [] },
  't-failed-step': {
    items: [
      {
        id: 'f-1',
        taskId: 't-failed-step',
        callId: 'cf-1',
        kind: 'tool',
        name: 'execute',
        status: 'failed',
        errorCode: 'sandbox_exit_nonzero',
        preview: 'python3 scripts/render_chart.py',
        outputPreview: 'ModuleNotFoundError: No module named matplotlib (exit 1)',
        startedAt: isoAt(30),
        durationMillis: 1400,
        revision: 1,
      },
    ],
  },
  't-queued': { items: [] },
};

const references: WorkRefSummary[] = [
  {
    ref: { refType: 'document', documentId: 'doc-1', revision: 4 },
    title: '外行看具身智能：从控制分层到端侧瓶颈',
    goalRevision: 1,
  },
];

const schedulesByTask: Record<string, Schedule[]> = {
  't-mcp-schedule': [
    {
      id: 'sched-1',
      conversationId: 'conv-audit',
      instruction: '每周五晚整理本周收集箱卡片并生成周报草稿',
      type: 'cron',
      cron: '0 18 * * 5',
      timeZone: 'Asia/Shanghai',
      status: 'active',
      nextRunAt: '2026-12-11T10:00:00Z',
      runAt: null,
      pauseReason: null,
      version: 1,
    } as unknown as Schedule,
  ],
};

function userMsg(id: string, content: string): ConversationMessage {
  return {
    id,
    conversationId: 'conv-audit',
    role: 'user',
    kind: 'user',
    content,
    references: [],
    sentReferences: [],
    createdAt: isoAt(0),
  } as unknown as ConversationMessage;
}

const triggerMessagesByTask: Record<string, ConversationMessage> = {
  't-wait': userMsg('m-wait', '帮我把这两张图整理并写到文章里'),
  't-replied': userMsg('m-replied', '你写到文章里了吗、'),
  't-complete': userMsg('m-complete', '帮我参考写作工作流笔记，梳理长文写作骨架'),
  't-direct': userMsg('m-direct', '用一句话总结怎么写清晰'),
};

const tasks: PersonalTask[] = [
  {
    id: 't-idle',
    goal: 'Case 1: 思考中（0 工具空态）',
    goalRevision: 1,
    status: 'running',
    currentAction: 'model',
    materials: [],
    proposals: [],
    deliveries: [],
    workspaceOutputs: [],
    modelRequests: 1,
    toolCalls: 0,
    activeMillis: 1200,
    historyTurns: 1,
    historyOmitted: 0,
    activityEvents: [],
  },
  {
    id: 't-active-steps',
    goal: 'Case 2: 运行中 + 思考流 + 步骤进行中（含 media 参数中文化）',
    goalRevision: 1,
    status: 'running',
    currentAction: 'search_knowledge',
    materials: [],
    proposals: [],
    deliveries: [],
    workspaceOutputs: [],
    modelRequests: 1,
    toolCalls: 2,
    activeMillis: 3000,
    historyTurns: 1,
    historyOmitted: 0,
    activityEvents: [
      {
        id: 'ev-think-1',
        conversationId: 'conv-audit',
        sequence: 1,
        occurredAt: isoAt(0.2),
        kind: 'thinking_delta',
        payload: {
          text: '先确认当前知识库文章支持的富媒体块能力，再检索关于思维导图写作工作流的笔记。',
        },
      },
    ],
  },
  {
    id: 't-wait',
    goal: 'Case 3: 等待回答问题 + 任务文件 (8) + Pending 确认卡对齐',
    goalRevision: 1,
    status: 'waiting_confirmation',
    materials: [],
    proposals: [pendingUserInputProposal],
    deliveries: [],
    workspaceOutputs: makeOutputs('t-wait', 8),
    sandbox: { status: 'idle', resumable: true },
    modelRequests: 2,
    toolCalls: 3,
    activeMillis: 8000,
    historyTurns: 2,
    historyOmitted: 0,
    activityEvents: [],
  },
  {
    id: 't-replied',
    goal: 'Case 4: 你写到文章里了吗（已回复卡片 + 任务文件 (8) + 继续思考对齐）',
    goalRevision: 1,
    status: 'running',
    currentAction: 'model',
    materials: [],
    proposals: [repliedUserInputProposal],
    deliveries: [],
    workspaceOutputs: makeOutputs('t-replied', 8),
    sandbox: { status: 'idle', resumable: true },
    modelRequests: 2,
    toolCalls: 3,
    activeMillis: 4000,
    historyTurns: 3,
    historyOmitted: 0,
    activityEvents: [],
  },
  {
    id: 't-complete',
    goal: 'Case 5: 已完成多步骤（批处理折叠 + 原地翻页 + 过程与耗时 ↗ + 正文 + 来源）',
    goalRevision: 1,
    status: 'completed',
    answer:
      '构建一篇结构清晰的长文，核心在于先建立「问题意识—核心论点—证据链条」的三层骨架，再将零散灵感嵌入对应段落。',
    materials: [
      {
        id: 'mat-1',
        title: '写作工作流笔记',
        revision: 4,
        documentId: 'doc-w',
        captureId: null,
        externalSource: null,
        characters: 820,
      },
    ],
    usedSources: [
      {
        sourceTaskId: 't-complete',
        material: {
          id: 'mat-1',
          title: '写作工作流笔记',
          revision: 4,
          documentId: 'doc-w',
          captureId: null,
          externalSource: null,
          characters: 820,
        },
      },
    ],
    proposals: [],
    deliveries: [],
    workspaceOutputs: [],
    modelRequests: 2,
    toolCalls: 4,
    activeMillis: 6200,
    historyTurns: 4,
    historyOmitted: 0,
    executionUsage: {
      modelAttempts: 2,
      toolAttempts: 4,
      modelCharges: 2,
      toolCharges: 4,
      outputTokensUsed: 1840,
      outputTokensReserved: 4096,
      outputUsageUnknownAttempts: 0,
    },
    activityEvents: [],
  },
  {
    id: 't-direct',
    goal: 'Case 6: 纯文本直接回复（0 工具）',
    goalRevision: 1,
    status: 'completed',
    answer: '好的，直接用简洁自然的分段语气即可。',
    materials: [],
    proposals: [],
    deliveries: [],
    workspaceOutputs: [],
    modelRequests: 0,
    toolCalls: 0,
    activeMillis: 2000,
    historyTurns: 1,
    historyOmitted: 0,
    activityEvents: [],
  },
  {
    id: 't-blocked',
    goal: 'Case 7: 子任务 + CheckpointGroup + 异常阻塞 Banner 全对齐',
    goalRevision: 1,
    status: 'blocked',
    blocker: 'model_request_timeout',
    canResume: true,
    materials: [],
    proposals: [autoEdit1, autoEdit2],
    deliveries: [],
    workspaceOutputs: [],
    delegatedTasks: [
      {
        id: 'child-ok',
        role: '资料核对',
        goal: '核对具身智能论文与硬件带宽数据',
        status: 'succeeded',
        summary: '已核对 3 篇核心论文与端侧内存带宽基准数据。',
        iterationCount: 2,
        maxIterations: 8,
        durationMs: 4200,
      },
      {
        id: 'child-timeout',
        role: '外部检索',
        goal: '拉取最新开源框架对比基准',
        status: 'failed',
        errorCode: 'timeout',
        errorMessage: '执行达到 180 秒上限',
        durationMs: 180_000,
      },
    ],
    modelRequests: 2,
    toolCalls: 2,
    activeMillis: 9000,
    historyTurns: 2,
    historyOmitted: 0,
    activityEvents: [],
  },
  {
    id: 't-proposals',
    goal: 'Case 8: 单次 Checkpoint + 待确认文章提案 + 已创建文章回执 + 单产物卡片',
    goalRevision: 1,
    status: 'waiting_confirmation',
    materials: [],
    proposals: [singleAutoEdit, pendingDocEditProposal, appliedDocCreateProposal],
    deliveries: [],
    workspaceOutputs: makeOutputs('t-proposals', 1),
    modelRequests: 2,
    toolCalls: 3,
    activeMillis: 5000,
    historyTurns: 2,
    historyOmitted: 0,
    activityEvents: [],
  },
  {
    id: 't-mcp-schedule',
    goal: 'Case 9: MCP 外部操作确认卡 + 定时任务回执卡对齐',
    goalRevision: 1,
    status: 'waiting_confirmation',
    materials: [],
    proposals: [pendingMcpActionProposal],
    deliveries: [],
    workspaceOutputs: [],
    modelRequests: 1,
    toolCalls: 1,
    activeMillis: 3200,
    historyTurns: 1,
    historyOmitted: 0,
    activityEvents: [],
  },
  {
    id: 't-failed-step',
    goal: 'Case 10: 失败工具步骤自动展开诊断 + 已停止 Banner + 未完成交付清单',
    goalRevision: 1,
    status: 'blocked',
    blocker: 'partial_delivery',
    canResume: true,
    materials: [],
    proposals: [],
    deliveries: [
      {
        deliveryId: 'del-1',
        kind: 'output',
        label: '端侧带宽对比图.png',
        required: true,
        status: 'failed',
        reason: 'output_missing',
      },
    ],
    workspaceOutputs: [],
    modelRequests: 1,
    toolCalls: 1,
    activeMillis: 4500,
    historyTurns: 1,
    historyOmitted: 0,
    activityEvents: [],
  },
  {
    id: 't-queued',
    goal: 'Case 11: 排队中任务（编辑/撤销操作栏与对齐）',
    goalRevision: 1,
    status: 'queued',
    materials: [],
    proposals: [],
    deliveries: [],
    workspaceOutputs: [],
    modelRequests: 0,
    toolCalls: 0,
    activeMillis: 0,
    historyTurns: 1,
    historyOmitted: 0,
    activityEvents: [],
  },
] as unknown as PersonalTask[];

const fakeApi = {
  proposal: async (id: string) => proposalDetails[id]!,
  executionItems: async (taskId: string, cursor?: string) => {
    if (cursor === 'earlier-page') {
      return {
        items: [
          {
            id: 'c-0',
            taskId,
            callId: 'cc-0',
            kind: 'tool',
            name: 'search_knowledge',
            status: 'completed',
            preview: '历史早期检索步骤',
            outputPreview: '找到 3 篇相关笔记',
            startedAt: isoAt(-2),
            durationMillis: 700,
            revision: 1,
          } satisfies ExecutionItem,
        ],
      };
    }
    return executionItemsByTask[taskId] ?? { items: [] };
  },
  executionItem: async (_taskId: string, itemId: string) => {
    const item = Object.values(executionItemsByTask)
      .flatMap(p => p.items)
      .find(i => i.id === itemId)!;
    if (itemId === 'f-1') {
      return {
        item,
        input: JSON.stringify({ command: 'python3 scripts/render_chart.py' }, null, 2),
        output: JSON.stringify(
          {
            exitCode: 1,
            stderr: 'Traceback (most recent call last):\nModuleNotFoundError: No module named matplotlib',
          },
          null,
          2,
        ),
        inputTruncated: false,
        outputTruncated: false,
      };
    }
    return {
      item,
      input: JSON.stringify({ topic: 'media' }, null, 2),
      output: JSON.stringify({ ok: true, blocks: ['dontskb-mindmap', 'mermaid'] }, null, 2),
      inputTruncated: false,
      outputTruncated: false,
    };
  },
  material: async () => ({
    id: 'mat-1',
    title: '写作工作流笔记',
    revision: 4,
    content: '这是关联材料内容。',
  }),
} as unknown as PersonalAgentApi;

function AuditApp() {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  const [workspaceOpen, setWorkspaceOpen] = useState(!compact);
  const [selectedTaskId, setSelectedTaskId] = useState<string>('t-complete');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('trace');
  const [selection, setSelection] = useState<WorkspaceSelection | null>(null);

  const workspaceTasks = useMemo(() => tasks.map(t => buildWorkspaceTaskData(t, undefined)), []);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <div className="cuelark-agent flex min-h-dvh w-full bg-kb-canvas text-kb-ink">
          <main data-audit-stream className="@container min-w-0 flex-1 px-4 py-6 sm:px-8">
            <div className="mx-auto max-w-[740px]">
              {tasks.map(t => (
                <TaskRow
                  key={t.id}
                  task={t}
                  triggerMessage={triggerMessagesByTask[t.id]}
                  schedules={schedulesByTask[t.id]}
                  changeSchedule={async () => {}}
                  references={references}
                  busy={false}
                  cancel={async () => {}}
                  action={async () => 'acknowledged'}
                  material={fakeApi.material}
                  pendingEdit={() => null}
                  proposalApi={fakeApi}
                  approvalScope="audit"
                  refreshAfterWrite={() => {}}
                  onOpenWorkspaceOutput={() => {
                    setSelectedTaskId(t.id);
                    setActiveTab('outputs');
                    setWorkspaceOpen(true);
                  }}
                  onOpenWorkspaceFiles={() => {
                    setSelectedTaskId(t.id);
                    setActiveTab('files');
                    setWorkspaceOpen(true);
                  }}
                  onOpenWorkspaceTrace={
                    compact
                      ? undefined
                      : tid => {
                          setSelectedTaskId(tid);
                          setActiveTab('trace');
                          setWorkspaceOpen(true);
                        }
                  }
                  onOpenDelegatedTask={(tid, cid) => {
                    setSelectedTaskId(tid);
                    setActiveTab('subagents');
                    setSelection({ kind: 'subagent', taskId: tid, childId: cid });
                    setWorkspaceOpen(true);
                  }}
                />
              ))}
            </div>
          </main>
          {workspaceOpen && !compact && (
            <aside
              data-audit-inspector
              className="sticky top-0 flex h-dvh w-[420px] shrink-0 flex-col border-l-[0.5px] border-kb-hairline p-3"
            >
              <WorkspacePane
                tasks={workspaceTasks}
                selectedTaskId={selectedTaskId}
                onSelectTask={setSelectedTaskId}
                activeTab={activeTab}
                onTabChange={setActiveTab}
                selection={selection}
                onSelectItem={setSelection}
                activeReviewProposalId={null}
                reviewPortalRef={() => {}}
                onClose={() => setWorkspaceOpen(false)}
                executionApi={fakeApi}
                readMaterial={fakeApi.material}
              />
            </aside>
          )}
        </div>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

function EditorAuditApp() {
  const [saveStatus, setSaveStatus] = useState<'saved' | 'dirty' | 'saving' | 'offline'>('saved');

  const statusNode = (
    <span aria-label="保存状态" data-save-status={saveStatus} className="inline-flex items-center gap-1.5">
      {saveStatus === 'offline' ? (
        <Badge tone="warning">尚未同步</Badge>
      ) : (
        <span
          className={
            saveStatus === 'saved'
              ? 'inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-[12px] leading-none font-medium text-kb-ink-2'
              : 'inline-flex items-center gap-1.5 rounded-full bg-kb-accent-soft/75 px-2 py-1 text-[12px] leading-none font-medium text-kb-accent-fg'
          }
        >
          {saveStatus === 'saved' ? (
            <Check aria-hidden className="size-3.5 shrink-0 text-kb-success/85" />
          ) : saveStatus === 'saving' ? (
            <Spinner className="size-3.5 shrink-0 text-kb-amber" />
          ) : (
            <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-kb-amber" />
          )}
          <span>{saveStatus === 'saved' ? '已保存' : '保存中…'}</span>
        </span>
      )}
    </span>
  );

  return (
    <TooltipProvider>
      <div className="kb-atmosphere flex min-h-dvh w-full bg-kb-canvas text-kb-ink" data-variant="quiet">
        <aside className="kb-glass-panel my-3 ml-3 hidden w-[244px] shrink-0 flex-col rounded-kb-panel p-4 md:flex">
          <div className="text-sm font-semibold text-kb-ink">DontsApp</div>
          <div className="mt-4 space-y-1.5 text-xs text-kb-ink-2">
            <div className="rounded-lg px-2 py-1.5">首页</div>
            <div className="rounded-lg px-2 py-1.5">收集箱</div>
            <div className="rounded-lg px-2 py-1.5">Agent</div>
            <div className="mt-4 px-2 text-[11px] text-kb-ink-3">页面</div>
            <div className="rounded-lg px-2 py-1.5">懂 Pi AI: 一套接口怎么接住…</div>
            <div className="rounded-lg bg-kb-well px-2 py-1.5 font-medium text-kb-ink">外行看具身智能：从控制分层…</div>
          </div>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar
            seamlessAtTop
            scrolled={false}
            title={
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="truncate text-kb-ink-2">懂 Pi AI: 一套接口怎么接住…</span>
                <span className="text-kb-ink-3">/</span>
                <span className="truncate font-medium text-kb-ink">
                  外行看具身智能：从控制分层到端侧瓶颈（Unrolling 图文版）
                </span>
              </div>
            }
            status={statusNode}
            actions={
              <>
                <IconButton variant="glass" size="lg" className="size-9" label="收藏" icon={<Star size={17} />} />
                <IconButton
                  variant="glass"
                  size="lg"
                  className="size-9"
                  label="专注模式"
                  icon={<Maximize2 size={17} />}
                />
                <IconButton variant="glass" size="lg" className="size-9" label="Agent" icon={<Sparkles size={17} />} />
                <IconButton variant="glass" size="lg" className="size-9" label="详情" icon={<PanelRight size={17} />} />
                <IconButton variant="glass" size="lg" className="size-9" label="更多" icon={<Ellipsis size={18} />} />
              </>
            }
          />
          <main className="flex-1 overflow-auto">
            <article className="writing-canvas kb-reading-sheet mx-auto mt-0.5 sm:mt-1 mb-10 w-[calc(100%-32px)] max-w-[780px] rounded-kb-hero-panel px-12 py-10">
              <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-kb-ink-2">
                <span>切换保存态预览：</span>
                {(['saved', 'dirty', 'saving', 'offline'] as const).map(s => (
                  <button
                    key={s}
                    type="button"
                    data-pick-save={s}
                    onClick={() => setSaveStatus(s)}
                    className="cursor-pointer rounded-full bg-kb-well px-2.5 py-1 text-kb-ink"
                  >
                    {s}
                  </button>
                ))}
              </div>
              <h1 className="m-0 mb-3 text-[32px] font-[650] leading-[1.24] text-kb-ink">
                外行看具身智能：从控制分层到端侧瓶颈（Unrolling 图文版）
              </h1>
              <div className="document-editor-content" data-audit-editor-prose>
                <h2>一、宏观闭环：System 0 / 1 / 2 分层异步架构</h2>
                <p>把具身智能的控制循环直接展开，先看一个最普通的任务：“把桌上的水杯递给我。”</p>
                <p>
                  如果按写普通 AI Agent 的思路，起一个单线程同步循环：读摄像头 → 调大模型 → 阻塞等返回 →
                  下发关节指令，这台机器人在现实世界里撑不过一秒就会拍在地上。根源在时间尺度的硬冲突：负责理解语义的大模型推理一次动辄百余毫秒，频率只有
                  7–10 Hz；但重力不等人，如果 1–2 毫秒内没能重新算出电机扭矩去对抗倾倒，硬件就会直接失控。
                </p>
              </div>
            </article>
          </main>
        </div>
      </div>
    </TooltipProvider>
  );
}

createRoot(document.getElementById('root')!).render(view === 'editor' ? <EditorAuditApp /> : <AuditApp />);
