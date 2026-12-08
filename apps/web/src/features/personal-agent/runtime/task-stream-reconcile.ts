import type { BackendComponents } from '@dontskb/api-client';
import { isRecord } from '../../../ui/format-utils';
import { collectSupersededTaskIds, isSupersededTask } from '../conversation/latest-task-edit';
import type {
  ConversationMessage,
  MemoryUpdateEvent,
  PersonalTask,
  TaskEvent,
  TaskSnapshot,
} from './task-stream-types';
import { mergeWorkspaceOutputs } from './workspace-outputs';

const ACTIVE_TASK_STATUSES = new Set(['queued', 'running', 'stopping', 'waiting_confirmation']);
const ACTIVE_TASK_COMPACT_DISABLED_REASON = '当前有任务运行、排队或等待确认，完成后可压缩上下文';

function resolveTaskExactInputTokens(task: BackendComponents['schemas']['AgentTask'] | undefined): number | null {
  const usage = task?.executionUsage;
  if (!usage) return null;
  if (
    typeof usage.latestInputTokens === 'number' &&
    Number.isFinite(usage.latestInputTokens) &&
    usage.latestInputTokens > 0
  ) {
    return Math.round(usage.latestInputTokens);
  }
  if (
    usage.modelAttempts === 1 &&
    typeof usage.inputTokens === 'number' &&
    Number.isFinite(usage.inputTokens) &&
    usage.inputTokens > 0
  ) {
    return Math.round(usage.inputTokens);
  }
  return null;
}

function reconcileExactBreakdown(
  exactTokens: number,
  breakdown: BackendComponents['schemas']['AgentConversationContextBreakdown'],
): BackendComponents['schemas']['AgentConversationContextBreakdown'] {
  const raw = [
    Math.max(0, breakdown.systemAndTools),
    Math.max(0, breakdown.compactionSummary),
    Math.max(0, breakdown.history),
    Math.max(0, breakdown.workingSet),
  ] as const;
  const baseSum = raw[0] + raw[1] + raw[2] + raw[3];
  if (exactTokens >= baseSum) {
    return {
      systemAndTools: raw[0],
      compactionSummary: raw[1],
      history: raw[2],
      workingSet: raw[3],
      currentTask: exactTokens - baseSum,
    };
  }
  if (baseSum <= 0 || exactTokens <= 0) {
    return {
      systemAndTools: 0,
      compactionSummary: 0,
      history: 0,
      workingSet: 0,
      currentTask: 0,
    };
  }
  const scaled = raw.map(value => Math.floor((value * exactTokens) / baseSum));
  let remainder = exactTokens - scaled.reduce((sum, value) => sum + value, 0);
  for (let i = 0; i < scaled.length && remainder > 0; i++) {
    if (raw[i]! > 0) {
      scaled[i] = scaled[i]! + 1;
      remainder -= 1;
    }
  }
  return {
    systemAndTools: scaled[0]!,
    compactionSummary: scaled[1]!,
    history: scaled[2]!,
    workingSet: scaled[3]!,
    currentTask: 0,
  };
}

export function deriveLiveContextUsage(
  previousUsage: BackendComponents['schemas']['AgentConversationContextUsage'] | null | undefined,
  eventUsage: BackendComponents['schemas']['AgentConversationContextUsage'] | null | undefined,
  currentTask: PersonalTask | undefined,
  updatedTask: BackendComponents['schemas']['AgentTask'] | undefined,
  nextTasks: readonly PersonalTask[],
): { contextUsage?: BackendComponents['schemas']['AgentConversationContextUsage'] } {
  if (eventUsage != null) {
    return { contextUsage: eventUsage };
  }
  if (previousUsage == null || updatedTask === undefined) {
    return {};
  }
  const hasActiveTask = nextTasks.some(
    task => !task.queueDisposition && !isSupersededTask(task) && ACTIVE_TASK_STATUSES.has(task.status),
  );
  const nextExact = resolveTaskExactInputTokens(updatedTask);
  const prevExact = resolveTaskExactInputTokens(currentTask);
  const exactChanged = nextExact !== null && (nextExact !== prevExact || nextExact !== previousUsage.usedTokens);
  const activeTaskUpdate =
    !updatedTask.queueDisposition && !isSupersededTask(updatedTask) && ACTIVE_TASK_STATUSES.has(updatedTask.status);
  const shouldUpdateExact = nextExact !== null && (activeTaskUpdate || exactChanged);
  const shouldDisableCompact = hasActiveTask && previousUsage.canCompact;
  if (!shouldUpdateExact && !shouldDisableCompact) {
    return {};
  }
  const nextUsage: BackendComponents['schemas']['AgentConversationContextUsage'] = {
    ...previousUsage,
    ...(shouldUpdateExact
      ? {
          usedTokens: nextExact,
          estimationMode: 'exact' as const,
          breakdown: reconcileExactBreakdown(nextExact, previousUsage.breakdown),
        }
      : {}),
    ...(hasActiveTask
      ? {
          canCompact: false,
          compactDisabledReason: ACTIVE_TASK_COMPACT_DISABLED_REASON,
        }
      : {}),
  };
  return { contextUsage: nextUsage };
}

function mergeActivityEvents(
  oldEvents: TaskEvent[] | undefined,
  nextEvents: TaskEvent[] | undefined,
): TaskEvent[] | undefined {
  if (!oldEvents?.length) return nextEvents;
  if (!nextEvents?.length) return oldEvents;
  if (oldEvents === nextEvents) return oldEvents;
  const merged = new Map<string, TaskEvent>();
  for (const event of oldEvents) merged.set(event.eventId, event);
  for (const event of nextEvents) merged.set(event.eventId, event);
  const values = [...merged.values()];
  if (values.length === oldEvents.length && values.every((event, index) => event === oldEvents[index])) {
    return oldEvents;
  }
  if (values.length === nextEvents.length && values.every((event, index) => event === nextEvents[index])) {
    return nextEvents;
  }
  return values;
}

function shallowEqualTask(a: unknown, b: unknown): boolean {
  if (!isRecord(a) || !isRecord(b)) return Object.is(a, b);
  const leftKeys = Object.keys(a);
  const rightKeys = Object.keys(b);
  if (leftKeys.length !== rightKeys.length) return false;
  for (const key of leftKeys) {
    if (!Object.hasOwn(b, key) || !Object.is(a[key], b[key])) return false;
  }
  return true;
}

/** Preserve only observed activity for this conversation when resynchronizing server state. */
export function retainActivity(fresh: TaskSnapshot, previous: TaskSnapshot | null): TaskSnapshot {
  if (fresh.conversation.id !== previous?.conversation.id) return fresh;
  const previousById = new Map(previous.tasks.map(item => [item.id, item]));
  let changed = false;
  const tasks = fresh.tasks.map(task => {
    const old = previousById.get(task.id);
    if (!old) return task;
    if (task === old) return old;
    const closedMessages =
      old.closedMessages && (!task.closedMessages || old.closedMessages.length > task.closedMessages.length)
        ? old.closedMessages
        : task.closedMessages;
    const sandboxCommands =
      old.sandboxCommands && (!task.sandboxCommands || old.sandboxCommands.length > task.sandboxCommands.length)
        ? old.sandboxCommands
        : task.sandboxCommands;
    const workspaceOutputs =
      old.goalRevision === task.goalRevision && old.workspaceOutputs?.length
        ? mergeWorkspaceOutputs(task.workspaceOutputs ?? [], old.workspaceOutputs)
        : task.workspaceOutputs;
    const activityEvents = mergeActivityEvents(old.activityEvents, task.activityEvents);
    const merged: PersonalTask =
      closedMessages === task.closedMessages &&
      sandboxCommands === task.sandboxCommands &&
      workspaceOutputs === task.workspaceOutputs &&
      activityEvents === task.activityEvents
        ? task
        : {
            ...task,
            ...(closedMessages !== undefined ? { closedMessages } : {}),
            ...(sandboxCommands !== undefined ? { sandboxCommands } : {}),
            ...(workspaceOutputs !== undefined ? { workspaceOutputs } : {}),
            ...(activityEvents !== undefined ? { activityEvents } : {}),
          };
    if (shallowEqualTask(merged, old)) {
      changed = true;
      return old;
    }
    if (merged !== task) changed = true;
    return merged;
  });
  const keepContextUsage = fresh.contextUsage == null && previous.contextUsage != null;
  let memoryUpdates = fresh.memoryUpdates;
  let memoryChanged = false;
  if (fresh.memoryUpdates?.length && previous.memoryUpdates?.length) {
    const revokedKeys = new Set<string>();
    for (const event of previous.memoryUpdates) {
      for (const item of event.items) {
        if (item.revoked === true) revokedKeys.add(`${item.id}:${item.revision}`);
      }
    }
    if (revokedKeys.size > 0) {
      const mergedUpdates = fresh.memoryUpdates.map(event => {
        let eventChanged = false;
        const items = event.items.map(item => {
          if (item.revoked !== true && revokedKeys.has(`${item.id}:${item.revision}`)) {
            eventChanged = true;
            return { ...item, revoked: true };
          }
          return item;
        });
        if (!eventChanged) return event;
        memoryChanged = true;
        return { ...event, items };
      });
      if (memoryChanged) memoryUpdates = mergedUpdates;
    }
  }
  const supersededIds = collectSupersededTaskIds(tasks);
  if (memoryUpdates?.length && supersededIds.size > 0) {
    const filteredMemory = memoryUpdates.filter(event => !event.taskId || !supersededIds.has(event.taskId));
    if (filteredMemory.length !== memoryUpdates.length) {
      memoryUpdates = filteredMemory;
      memoryChanged = true;
    }
  }
  if (!changed && !keepContextUsage && !memoryChanged) return fresh;
  return {
    ...fresh,
    ...(changed ? { tasks } : {}),
    ...(keepContextUsage ? { contextUsage: previous.contextUsage } : {}),
    ...(memoryChanged ? { memoryUpdates } : {}),
  };
}

/** Optimistically mark a revoked memory receipt item across the conversation snapshot. */
export function markMemoryItemRevoked(snapshot: TaskSnapshot, memoryId: string, revision?: number): TaskSnapshot {
  if (!snapshot.memoryUpdates?.length) return snapshot;
  let changed = false;
  const memoryUpdates = snapshot.memoryUpdates.map(event => {
    let eventChanged = false;
    const items = event.items.map(item => {
      if (item.id !== memoryId) return item;
      if (revision !== undefined && item.revision !== revision) return item;
      if (item.revoked === true) return item;
      eventChanged = true;
      return { ...item, revoked: true };
    });
    if (!eventChanged) return event;
    changed = true;
    return { ...event, items };
  });
  return changed ? { ...snapshot, memoryUpdates } : snapshot;
}

/** Accept newer detail bytes without advancing the conversation stream or reviving an earlier goal. */
export function applyWorkspaceDetailOutputs(
  snapshot: TaskSnapshot,
  detail: BackendComponents['schemas']['AgentTaskWorkspace'],
): TaskSnapshot {
  const task = snapshot.tasks.find(item => item.id === detail.taskId);
  if (!task || task.goalRevision !== detail.goalRevision || !detail.outputs.length) return snapshot;
  const workspaceOutputs = mergeWorkspaceOutputs(task.workspaceOutputs ?? [], detail.outputs);
  if (workspaceOutputs === task.workspaceOutputs) return snapshot;
  return { ...snapshot, tasks: snapshot.tasks.map(item => (item === task ? { ...task, workspaceOutputs } : item)) };
}

/** Overlay acknowledged writes without advancing the event cursor or replacing newer stream state. */
export function mergeMessageReceipt(
  snapshot: TaskSnapshot,
  receipt: BackendComponents['schemas']['AgentMessageAccepted'],
): TaskSnapshot {
  if (receipt.userMessage.conversationId !== snapshot.conversation.id) return snapshot;
  let messages = snapshot.messages ?? [];
  for (const incoming of [receipt.userMessage, receipt.assistantMessage]) {
    if (!incoming) continue;
    const current = messages.find(message => message.id === incoming.id);
    if (!current) messages = [...messages, incoming];
    else if (!current.linkedTaskId && incoming.linkedTaskId) {
      const linkedTaskId = incoming.linkedTaskId;
      messages = messages.map(message => (message.id === incoming.id ? { ...message, linkedTaskId } : message));
    }
  }
  const task = receipt.task;
  const supersededTaskId = receipt.supersededTaskId ?? null;
  let tasks = snapshot.tasks;
  if (supersededTaskId && task) {
    let marked = false;
    const nextTasks = tasks.map(current => {
      if (current.id !== supersededTaskId) return current;
      const alreadySuperseded = isSupersededTask(current);
      if (alreadySuperseded && current.status !== 'waiting_confirmation') return current;
      marked = true;
      return {
        ...current,
        ...(current.status === 'waiting_confirmation' ? { status: 'cancelled' as const } : {}),
        supersededByTaskId: task.id,
      };
    });
    if (marked) tasks = nextTasks;
  }
  if (task && !tasks.some(current => current.id === task.id)) {
    tasks = [...tasks, task];
  }
  let memoryUpdates: MemoryUpdateEvent[] | undefined = snapshot.memoryUpdates;
  if (supersededTaskId && memoryUpdates?.some(event => event.taskId === supersededTaskId)) {
    memoryUpdates = memoryUpdates.filter(event => event.taskId !== supersededTaskId);
  }
  return messages === snapshot.messages && tasks === snapshot.tasks && memoryUpdates === snapshot.memoryUpdates
    ? snapshot
    : {
        ...snapshot,
        messages,
        tasks,
        ...(memoryUpdates !== undefined && memoryUpdates !== snapshot.memoryUpdates ? { memoryUpdates } : {}),
      };
}

/** Overlay an acknowledged manual compaction without advancing the stream cursor or duplicating SSE messages. */
export function mergeCompactionReceipt(
  snapshot: TaskSnapshot,
  compaction: BackendComponents['schemas']['AgentConversationCompaction'],
): TaskSnapshot {
  if (compaction.conversationId !== snapshot.conversation.id) return snapshot;
  const messages = snapshot.messages ?? [];
  if (messages.some(message => message.id === compaction.messageId)) return snapshot;
  const summaryMessage: ConversationMessage = {
    id: compaction.messageId,
    conversationId: compaction.conversationId,
    role: 'system',
    kind: 'compaction_summary',
    content: compaction.summary,
    references: [],
    compactionMeta: {
      compactedTurns: compaction.compactedTurns,
      sourceChars: compaction.sourceChars,
      summaryChars: compaction.summaryChars,
      instruction: compaction.instruction ?? null,
    },
    createdAt: compaction.createdAt,
  };
  return { ...snapshot, messages: [...messages, summaryMessage] };
}
