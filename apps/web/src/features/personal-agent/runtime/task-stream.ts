import type { BackendComponents } from '@dontskb/api-client';

import { mergeWorkspaceOutputs } from './workspace-outputs';

export type ConversationMessage = BackendComponents['schemas']['AgentConversationMessage'];
export type DeliveryItem = BackendComponents['schemas']['AgentDeliveryItem'];
export type WorkRef = BackendComponents['schemas']['AgentWorkRef'];
export type WorkRefSummary = BackendComponents['schemas']['AgentWorkRefSummary'];
export type TaskSnapshot = Omit<BackendComponents['schemas']['AgentSnapshot'], 'tasks'> & { tasks: PersonalTask[] };
export type TaskEvent = BackendComponents['schemas']['AgentEvent'];
export type PersonalTask = BackendComponents['schemas']['AgentTask'] & {
  activityEvents?: TaskEvent[];
  closedMessages?: BackendComponents['schemas']['AgentStreamMessage'][];
  sandboxCommands?: BackendComponents['schemas']['AgentSandboxCommand'][];
};

export class TaskResyncRequired extends Error {
  constructor() {
    super('任务状态需要重新同步。');
  }
}

export function workRefKey(ref: WorkRef): string {
  switch (ref.refType) {
    case 'material':
      return `material:${ref.sourceTaskId}:${ref.materialId}`;
    case 'document':
      return `document:${ref.documentId}:r${ref.revision}`;
    case 'capture':
      return `capture:${ref.captureId}:r${ref.revision}`;
    case 'output':
      return `output:${ref.sourceTaskId}:${ref.outputId}:v${ref.version}`;
    case 'proposal':
      return `proposal:${ref.proposalId}`;
    case 'task':
      return `task:${ref.taskId}:r${ref.goalRevision}`;
  }
}

const VALID_EVENT_KINDS = new Set([
  'message',
  'schedule_changed',
  'approval_mode_changed',
  'reasoning_effort_changed',
  'delivery',
  'task',
  'message_delta',
  'message_closed',
  'result',
  'error',
  'activity',
  'approval',
  'thinking_delta',
  'sandbox_state',
  'workspace_checkpointed',
  'workspace_output',
  'sandbox_command',
]);

function eventValue(value: unknown, conversationId: string): TaskEvent {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('schemaVersion' in value) ||
    value.schemaVersion !== 2 ||
    !('conversationId' in value) ||
    value.conversationId !== conversationId ||
    !('sequence' in value) ||
    !Number.isSafeInteger(value.sequence) ||
    (value.sequence as number) < 1 ||
    !('eventId' in value) ||
    typeof value.eventId !== 'string' ||
    !('kind' in value) ||
    !VALID_EVENT_KINDS.has(String(value.kind)) ||
    !('payload' in value) ||
    typeof value.payload !== 'object' ||
    value.payload === null
  )
    throw new TaskResyncRequired();
  if ('taskId' in value && value.taskId !== null && value.taskId !== undefined && typeof value.taskId !== 'string')
    throw new TaskResyncRequired();
  const event = value as TaskEvent;
  if (
    event.kind !== 'message' &&
    event.kind !== 'schedule_changed' &&
    event.kind !== 'approval_mode_changed' &&
    event.kind !== 'reasoning_effort_changed' &&
    (typeof event.taskId !== 'string' || !event.taskId)
  )
    throw new TaskResyncRequired();
  if (event.kind === 'message') {
    const message = event.payload.message;
    if (
      typeof message !== 'object' ||
      message === null ||
      typeof message.id !== 'string' ||
      !message.id ||
      message.conversationId !== conversationId
    )
      throw new TaskResyncRequired();
  }
  requireMessageIdentity(event);
  return event;
}

function requireMessageIdentity(event: TaskEvent) {
  if (
    (event.kind === 'message_delta' || event.kind === 'message_closed') &&
    (typeof event.payload.messageId !== 'string' || !event.payload.messageId)
  )
    throw new TaskResyncRequired();
}

/** Incremental UTF-8/SSE parser for the Java product protocol (schemaVersion=2). */
export async function* parseTaskEvents(
  chunks: AsyncIterable<Uint8Array>,
  conversationId: string,
): AsyncGenerator<TaskEvent> {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let buffer = '';
  let scanned = 0;
  const delimiter = /\r?\n\r?\n/g;
  for await (const chunk of chunks) {
    buffer += decoder.decode(chunk, { stream: true });
    if (buffer.length > 196608) throw new TaskResyncRequired();
    for (;;) {
      delimiter.lastIndex = scanned;
      const boundary = delimiter.exec(buffer);
      if (boundary === null) {
        scanned = Math.max(0, buffer.length - 3);
        break;
      }
      const frame = buffer.slice(0, boundary.index);
      buffer = buffer.slice(boundary.index + boundary[0].length);
      scanned = 0;
      const lines = frame.split(/\r?\n/);
      const kind = lines
        .find(line => line.startsWith('event:'))
        ?.slice(6)
        .trim();
      const data = lines
        .filter(line => line.startsWith('data:'))
        .map(line => line.slice(5).replace(/^ /, ''))
        .join('\n');
      if (!data || kind === 'heartbeat') continue;
      let value: unknown;
      try {
        value = JSON.parse(data);
      } catch {
        throw new TaskResyncRequired();
      }
      yield eventValue(value, conversationId);
    }
  }
  decoder.decode();
  // An incomplete network frame is intentionally replayed from the last committed sequence.
}

function upsertMessage(messages: ConversationMessage[], incoming: ConversationMessage): ConversationMessage[] {
  const index = messages.findIndex(item => item.id === incoming.id);
  if (index >= 0) return messages.map((item, idx) => (idx === index ? incoming : item));
  return [...messages, incoming];
}

function upsertReference(references: WorkRefSummary[], incoming: WorkRefSummary | undefined): WorkRefSummary[] {
  if (!incoming) return references;
  const key = workRefKey(incoming.ref);
  const index = references.findIndex(item => workRefKey(item.ref) === key);
  if (index >= 0) return references.map((item, idx) => (idx === index ? incoming : item));
  return [incoming, ...references];
}

function mergeTaskUpdate(
  current: PersonalTask | undefined,
  update: BackendComponents['schemas']['AgentTask'],
  event: TaskEvent,
  deliveriesOverride?: DeliveryItem[],
): PersonalTask {
  if (
    update.id !== event.taskId ||
    update.conversationId !== event.conversationId ||
    !Number.isSafeInteger(update.goalRevision)
  )
    throw new TaskResyncRequired();
  if (current?.messageHistory && current.goalRevision !== update.goalRevision) throw new TaskResyncRequired();
  const activityEvents = current?.activityEvents ?? [];
  return {
    ...update,
    deliveries: deliveriesOverride ?? update.deliveries ?? current?.deliveries ?? [],
    ...(current?.goalRevision === update.goalRevision &&
    current.delegatedTasks !== undefined &&
    update.delegatedTasks === undefined
      ? { delegatedTasks: current.delegatedTasks }
      : {}),
    ...(current?.messageHistory && !update.messageHistory ? { messageHistory: current.messageHistory } : {}),
    ...(current?.closedMessages ? { closedMessages: current.closedMessages } : {}),
    ...(current?.sandboxCommands ? { sandboxCommands: current.sandboxCommands } : {}),
    ...(current?.workspaceOutputs && current.goalRevision === update.goalRevision
      ? { workspaceOutputs: mergeWorkspaceOutputs(current.workspaceOutputs, update.workspaceOutputs ?? []) }
      : {}),
    ...(current?.inputAssets && update.inputAssets === undefined ? { inputAssets: current.inputAssets } : {}),
    ...(current?.currentMessageId && !update.currentMessageId
      ? { currentMessageId: current.currentMessageId, currentText: current.currentText }
      : {}),
    activityEvents: event.kind === 'activity' ? [...activityEvents, event] : activityEvents,
  };
}

function withCurrentAction(task: PersonalTask, currentAction: string): PersonalTask {
  if (currentAction) {
    return { ...task, currentAction };
  }
  const { currentAction: _cleared, ...rest } = task;
  return rest;
}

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

function deriveLiveContextUsage(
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
  const hasActiveTask = nextTasks.some(task => !task.queueDisposition && ACTIVE_TASK_STATUSES.has(task.status));
  const nextExact = resolveTaskExactInputTokens(updatedTask);
  const prevExact = resolveTaskExactInputTokens(currentTask);
  const exactChanged = nextExact !== null && (nextExact !== prevExact || nextExact !== previousUsage.usedTokens);
  const activeTaskUpdate = !updatedTask.queueDisposition && ACTIVE_TASK_STATUSES.has(updatedTask.status);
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

export function applyTaskEvent(snapshot: TaskSnapshot, event: TaskEvent): TaskSnapshot {
  if (event.conversationId !== snapshot.conversation.id) throw new TaskResyncRequired();
  if (event.sequence <= snapshot.sequence) return snapshot;
  if (event.sequence !== snapshot.sequence + 1) throw new TaskResyncRequired();
  requireMessageIdentity(event);

  const contextUsagePatch = event.payload.contextUsage != null ? { contextUsage: event.payload.contextUsage } : {};

  if (event.kind === 'schedule_changed') {
    return {
      ...snapshot,
      conversation: { ...snapshot.conversation, sequence: event.sequence },
      ...contextUsagePatch,
      sequence: event.sequence,
    };
  }
  if (event.kind === 'approval_mode_changed') {
    const nextMode = event.payload.approvalMode;
    return {
      ...snapshot,
      conversation: {
        ...snapshot.conversation,
        ...(nextMode ? { approvalMode: nextMode } : {}),
        ...(event.occurredAt ? { updatedAt: event.occurredAt } : {}),
        sequence: event.sequence,
      },
      ...contextUsagePatch,
      sequence: event.sequence,
    };
  }
  if (event.kind === 'reasoning_effort_changed') {
    const nextEffort = event.payload.reasoningEffort ?? null;
    return {
      ...snapshot,
      conversation: {
        ...snapshot.conversation,
        reasoningEffort: nextEffort,
        ...(event.occurredAt ? { updatedAt: event.occurredAt } : {}),
        sequence: event.sequence,
      },
      ...contextUsagePatch,
      sequence: event.sequence,
    };
  }
  let messages = snapshot.messages ?? [];
  let tasks = snapshot.tasks;
  const references = upsertReference(snapshot.references ?? [], event.payload.reference);
  const update = event.payload.task;

  if (event.kind === 'message') {
    const incoming = event.payload.message;
    if (
      typeof incoming !== 'object' ||
      incoming === null ||
      typeof incoming.id !== 'string' ||
      !incoming.id ||
      incoming.conversationId !== event.conversationId
    )
      throw new TaskResyncRequired();
    messages = upsertMessage(messages, incoming);
    if (update !== undefined) {
      const current = tasks.find(task => task.id === update.id);
      const next = mergeTaskUpdate(current, update, { ...event, taskId: update.id });
      tasks = current ? tasks.map(task => (task.id === update.id ? next : task)) : [...tasks, next];
    }
    const messageUsagePatch = deriveLiveContextUsage(
      snapshot.contextUsage,
      event.payload.contextUsage,
      update ? snapshot.tasks.find(task => task.id === update.id) : undefined,
      update,
      tasks,
    );
    return {
      ...snapshot,
      conversation: { ...snapshot.conversation, sequence: event.sequence },
      messages,
      tasks,
      references,
      ...messageUsagePatch,
      sequence: event.sequence,
    };
  }

  if (typeof event.taskId !== 'string' || !event.taskId) throw new TaskResyncRequired();
  const current = tasks.find(task => task.id === event.taskId);

  if (event.kind === 'delivery') {
    const incomingDeliveries = Array.isArray(event.payload.deliveries) ? event.payload.deliveries : undefined;
    if (update !== undefined) {
      const next = mergeTaskUpdate(current, update, event, incomingDeliveries);
      tasks = current ? tasks.map(task => (task.id === update.id ? next : task)) : [...tasks, next];
    } else if (current && incomingDeliveries) {
      tasks = tasks.map(task => (task.id === current.id ? { ...task, deliveries: incomingDeliveries } : task));
    } else {
      throw new TaskResyncRequired();
    }
  } else if (
    event.kind === 'thinking_delta' ||
    (event.kind === 'activity' &&
      (event.payload.executionItem !== undefined || typeof event.payload.currentAction === 'string') &&
      update === undefined)
  ) {
    if (!current) throw new TaskResyncRequired();
    const item = event.payload.executionItem;
    if (item && (item.taskId !== current.id || !item.id || !Number.isSafeInteger(item.revision) || item.revision < 1))
      throw new TaskResyncRequired();
    const hasCurrentAction = event.kind === 'activity' && typeof event.payload.currentAction === 'string';
    const nextAction = hasCurrentAction ? event.payload.currentAction : undefined;
    tasks = tasks.map(task => {
      if (task.id !== current.id) return task;
      const base = nextAction !== undefined ? withCurrentAction(task, nextAction) : task;
      return { ...base, activityEvents: [...(task.activityEvents ?? []), event] };
    });
  } else if (event.kind === 'workspace_output' && current && event.payload.sandbox?.output) {
    const output = event.payload.sandbox.output;
    tasks = tasks.map(task => {
      if (task.id !== current.id) return task;
      const next = update ? mergeTaskUpdate(task, update, event) : task;
      return { ...next, workspaceOutputs: mergeWorkspaceOutputs(next.workspaceOutputs ?? [], [output]) };
    });
  } else if (event.kind === 'sandbox_command' && current && event.payload.sandbox?.command) {
    const command = event.payload.sandbox.command;
    tasks = tasks.map(task => {
      if (task.id !== current.id) return task;
      const existing = task.sandboxCommands ?? [];
      const index = existing.findIndex(item => item.callId === command.callId);
      const sandboxCommands =
        index >= 0 ? existing.map((item, idx) => (idx === index ? command : item)) : [...existing, command];
      return {
        ...task,
        ...(update ? mergeTaskUpdate(task, update, event) : {}),
        sandboxCommands,
      };
    });
  } else if (update !== undefined) {
    const next = mergeTaskUpdate(current, update, event);
    tasks = current ? tasks.map(task => (task.id === update.id ? next : task)) : [...tasks, next];
  } else if (event.kind === 'message_closed' && current && typeof event.payload.messageId === 'string') {
    const id = event.payload.messageId;
    if (current.currentMessageId !== id) throw new TaskResyncRequired();
    const { currentMessageId: _id, currentText: _text, ...rest } = current;
    const closedMessages = event.payload.discarded
      ? (current.closedMessages ?? []).filter(message => message.id !== id)
      : [...(current.closedMessages ?? []), { id, text: current.currentText ?? '' }];
    tasks = tasks.map(task => (task.id === current.id ? { ...rest, closedMessages } : task));
  } else if (
    event.kind === 'message_delta' &&
    current &&
    typeof event.payload.text === 'string' &&
    event.payload.messageId
  ) {
    if (current.currentMessageId && current.currentMessageId !== event.payload.messageId)
      throw new TaskResyncRequired();
    const text = event.payload.text;
    const id = event.payload.messageId;
    tasks = tasks.map(task =>
      task.id === current.id
        ? {
            ...task,
            currentMessageId: id,
            currentText: task.currentMessageId === id ? (task.currentText ?? '') + text : text,
          }
        : task,
    );
  } else throw new TaskResyncRequired();
  const resolvedContextUsagePatch = deriveLiveContextUsage(
    snapshot.contextUsage,
    event.payload.contextUsage,
    current,
    update,
    tasks,
  );
  return {
    ...snapshot,
    conversation: { ...snapshot.conversation, sequence: event.sequence },
    messages,
    tasks,
    references,
    ...resolvedContextUsagePatch,
    sequence: event.sequence,
  };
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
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
  if (!changed && !keepContextUsage) return fresh;
  return {
    ...fresh,
    ...(changed ? { tasks } : {}),
    ...(keepContextUsage ? { contextUsage: previous.contextUsage } : {}),
  };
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
  const tasks =
    task && !snapshot.tasks.some(current => current.id === task.id) ? [...snapshot.tasks, task] : snapshot.tasks;
  return messages === snapshot.messages && tasks === snapshot.tasks ? snapshot : { ...snapshot, messages, tasks };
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
