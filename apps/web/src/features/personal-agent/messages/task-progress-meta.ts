import type { PersonalTask } from '../runtime/task-stream';
import {
  type ExecutionItem,
  type ExecutionTimelineEntry,
  executionStatusLabels,
  isExecutionFailure,
} from './execution-item';
import { cleanPreview } from './execution-tool-meta';
import { deliveryStatusLabels } from './task-banner';

export const TOOL_DISPLAY_LABELS: Record<string, string> = {
  read_doc: '读取文章',
  write_doc: '写入文章',
  edit_doc: '修改文章',
  render_diagram: '渲染图表',
  read_file: '读取文件',
  write_file: '编写代码文件',
  edit_file: '修改代码文件',
  execute: '运行代码',
  publish_output: '发布产物',
  search: '搜索知识库',
  read_ref: '读取引用材料',
  capture: '管理收集箱',
  manage_doc: '管理文档',
  manage_blog: '管理博客与分享',
  workspace: '工作区管理',
  web_search: '搜索互联网',
  web_fetch: '提取网页',
  ask_user: '向用户确认',
  delegate_tasks: '分派子任务',
  manage_schedule: '管理定时计划',
  load_skill: '加载技能',
  memory: '个人记忆',
  mcp_discover: '查看外部服务',
  mcp_call: '调用外部服务',
  context_compaction: '自动压缩上下文',
};

export function toolDisplayLabel(name: string, displayLabel?: string | null): string {
  const custom = displayLabel?.trim();
  if (custom) return custom;
  const normalized = name.startsWith('preparing:') ? name.slice('preparing:'.length) : name;
  return TOOL_DISPLAY_LABELS[normalized] ?? name;
}

export function formatTaskActionLabel(action: string): string {
  if (action.startsWith('preparing:')) {
    return `正在准备：${TOOL_DISPLAY_LABELS[action.slice('preparing:'.length)] ?? '工具操作'}`;
  }
  return TOOL_DISPLAY_LABELS[action] ?? '工具操作';
}

export interface CompletedAutoCompaction {
  id: string;
  preview: string;
}

export function isCompactionExecutionItem(item: Pick<ExecutionItem, 'kind' | 'name'>): boolean {
  return item.kind === 'compaction' || item.name === 'context_compaction';
}

function resolveLatestLiveExecutionItems(task: PersonalTask): ExecutionItem[] {
  const merged = new Map<string, ExecutionItem>();
  for (const event of task.activityEvents ?? []) {
    const item = event.payload.executionItem;
    if (!item) continue;
    const previous = merged.get(item.id);
    if (!previous || item.revision >= previous.revision) {
      merged.set(item.id, item);
    }
  }
  return [...merged.values()];
}

export function isTaskAutoCompacting(
  task: PersonalTask | null | undefined,
  executionItems?: readonly ExecutionItem[],
): boolean {
  if (!task || task.status !== 'running') return false;
  if (task.currentAction === 'context_compaction') return true;
  const items = executionItems ?? resolveLatestLiveExecutionItems(task);
  return items.some(item => isCompactionExecutionItem(item) && item.status === 'running');
}

export function findCompletedAutoCompactions(executionItems: readonly ExecutionItem[]): CompletedAutoCompaction[] {
  return executionItems
    .filter(item => isCompactionExecutionItem(item) && item.status === 'completed')
    .map(item => ({
      id: item.id,
      preview: cleanPreview(item.preview),
    }));
}

export interface TaskProgressHeaderState {
  active: boolean;
  moving: boolean;
  autoCompacting: boolean;
  seconds: number;
  formattedDuration: string;
  title: string;
  thinking: string;
  isThinkingStreaming: boolean;
  stepTotal: number;
  stepDone: number;
  headerMeta: string | undefined;
  headerProgress: number | undefined;
  headerProgressTone: 'amber' | 'danger' | 'muted';
  canOpenProcess: boolean;
  footerSummary: string;
}

export function deriveTaskProgressHeader({
  task,
  hasText,
  createdSchedules,
  visibleItems,
  timelineEntries,
  expanded,
  hasOpenWorkspaceTrace,
}: {
  task: PersonalTask;
  hasText: boolean;
  createdSchedules: number;
  visibleItems: readonly ExecutionItem[];
  timelineEntries: readonly ExecutionTimelineEntry[];
  expanded: boolean;
  hasOpenWorkspaceTrace: boolean;
}): TaskProgressHeaderState {
  const active = task.status === 'running' || task.status === 'stopping';
  const autoCompacting = isTaskAutoCompacting(task, visibleItems);
  const moving = Boolean(
    autoCompacting ||
      (active && task.status !== 'stopping' && (!hasText || (task.currentAction && task.currentAction !== 'model'))),
  );
  const seconds = Math.floor(task.activeMillis / 1000);
  const formattedDuration = seconds >= 60 ? `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒` : `${seconds} 秒`;
  const noteworthy = visibleItems.filter(
    item =>
      item.kind === 'tool' &&
      ['failed', 'needs_correction', 'interrupted', 'unknown', 'rejected', 'waiting_confirmation'].includes(
        item.status,
      ),
  );
  const latestIssue = noteworthy.at(-1);
  const pendingProposals = task.proposals?.filter(proposal => proposal.status === 'pending') ?? [];
  const deliveries = task.deliveries ?? [];
  const gap = deliveries.find(
    item => item.required && item.status !== 'delivered' && item.status !== 'pending_approval',
  );
  const delivered = deliveries.find(item => item.kind !== 'answer' && item.status === 'delivered');

  function settledTitle(): string {
    switch (task.status) {
      case 'waiting_confirmation':
        return pendingProposals.some(proposal => proposal.kind === 'user_input') ? '等待你回答问题' : '等待你确认操作';
      case 'blocked':
        if (task.blocker === 'external_outcome_unknown') return '操作结果待核实';
        if (task.blocker === 'revision_conflict') return '文章版本冲突';
        if (task.blocker === 'proposal_rejected') return '已放弃本次提案';
        if (latestIssue && latestIssue.errorCode && latestIssue.errorCode === task.blocker) {
          return `${latestIssue.displayLabel?.trim() || formatTaskActionLabel(latestIssue.name)} · ${executionStatusLabels[latestIssue.status]}`;
        }
        return '任务已暂停';
      case 'cancelled':
        return '任务已停止';
      case 'queued':
        return '等待执行';
      case 'completed': {
        let result = '处理完成';
        if (gap) result = `${gap.label} · ${deliveryStatusLabels[gap.status]}`;
        else if (createdSchedules)
          result = createdSchedules === 1 ? '已创建定时计划' : `已创建 ${createdSchedules} 个定时计划`;
        else if (delivered) result = `已交付 · ${delivered.label}`;
        else if (task.answer?.trim()) result = '已回复';
        return seconds > 0 ? `${result} · ${formattedDuration}` : result;
      }
      default:
        return '执行记录';
    }
  }

  const runningTool = visibleItems
    .filter(item => (item.kind === 'tool' || item.kind === 'compaction') && item.status === 'running')
    .at(-1);
  const currentTool = task.currentAction && task.currentAction !== 'model' ? task.currentAction : runningTool?.name;
  const currentToolLabel =
    currentTool && runningTool?.displayLabel?.trim() && currentTool === runningTool.name
      ? runningTool.displayLabel.trim()
      : currentTool
        ? formatTaskActionLabel(currentTool)
        : null;
  const title =
    task.status === 'stopping'
      ? '正在停止'
      : autoCompacting
        ? '正在自动压缩上下文'
        : moving
          ? task.workflow
            ? {
                read_source: '正在读取材料',
                draft: task.workflow.type === 'organize_capture' ? '正在起草内容' : '正在生成新图',
                render: '正在渲染图表',
                visual_review: '正在检查图表',
                prepare_review: '正在准备审阅',
              }[task.workflow.step]
            : (currentToolLabel ?? '思考中')
          : active
            ? '正在回复'
            : settledTitle();

  const thinking = (task.activityEvents ?? [])
    .filter(event => event.kind === 'thinking_delta')
    .map(event => event.payload.text ?? '')
    .join('');
  const lastEvent = (task.activityEvents ?? []).at(-1);
  const isThinkingStreaming =
    Boolean(thinking) &&
    active &&
    !hasText &&
    (!task.currentAction || task.currentAction === 'model') &&
    lastEvent?.kind === 'thinking_delta';

  const hasItems = timelineEntries.length > 0;
  const stepTotal = timelineEntries.length;
  const stepDone = timelineEntries.filter(
    entry =>
      entry.kind === 'batch' ||
      entry.item.kind === 'message' ||
      entry.item.status === 'completed' ||
      entry.item.status === 'final_candidate',
  ).length;
  const hasFailedStep = timelineEntries.some(
    entry => entry.kind === 'single' && entry.item.kind === 'tool' && isExecutionFailure(entry.item.status),
  );
  const headerMeta = active
    ? [stepTotal > 0 ? `${stepDone}/${stepTotal}` : null, seconds > 0 ? formattedDuration : null]
        .filter(Boolean)
        .join(' · ') || undefined
    : expanded && stepTotal > 0
      ? `${stepDone}/${stepTotal}`
      : undefined;
  const headerProgress = active
    ? stepTotal > 0
      ? Math.min(0.95, Math.max(0.12, stepDone / stepTotal))
      : undefined
    : expanded && stepTotal > 0
      ? hasFailedStep
        ? stepDone > 0
          ? stepDone / stepTotal
          : 1
        : stepDone / stepTotal
      : undefined;
  const headerProgressTone: 'amber' | 'danger' | 'muted' = hasFailedStep
    ? 'danger'
    : !active && stepDone < stepTotal
      ? 'muted'
      : 'amber';
  const canOpenProcess =
    !active &&
    hasOpenWorkspaceTrace &&
    (hasItems ||
      (task.toolCalls ?? 0) > 0 ||
      (task.modelRequests ?? 0) > 0 ||
      (task.delegatedTasks?.length ?? 0) > 0 ||
      (task.materials?.length ?? 0) > 0);
  const outputTokens =
    task.executionUsage &&
    typeof task.executionUsage.outputTokensUsed === 'number' &&
    task.executionUsage.outputTokensUsed > 0
      ? task.executionUsage.outputTokensUsed
      : null;
  const footerSummary = [
    outputTokens !== null ? `${outputTokens.toLocaleString('zh-CN')} tokens` : stepTotal > 0 ? `${stepTotal} 步` : null,
    seconds > 0 ? formattedDuration : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return {
    active,
    moving,
    autoCompacting,
    seconds,
    formattedDuration,
    title,
    thinking,
    isThinkingStreaming,
    stepTotal,
    stepDone,
    headerMeta,
    headerProgress,
    headerProgressTone,
    canOpenProcess,
    footerSummary,
  };
}
