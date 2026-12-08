import type { BackendComponents } from '@dontskb/api-client';
import { collectSupersededTaskIds } from '../conversation/latest-task-edit';
import { deriveLiveContextUsage } from './task-stream-reconcile';
import {
  type ConversationMessage,
  type DeliveryItem,
  type MemoryUpdateEvent,
  type PersonalTask,
  requireMessageIdentity,
  type TaskEvent,
  TaskResyncRequired,
  type TaskSnapshot,
  type WorkRefSummary,
  workRefKey,
} from './task-stream-types';
import { mergeWorkspaceOutputs } from './workspace-outputs';

export {
  applyWorkspaceDetailOutputs,
  markMemoryItemRevoked,
  mergeCompactionReceipt,
  mergeMessageReceipt,
  retainActivity,
} from './task-stream-reconcile';
export {
  type ConversationMessage,
  type DeliveryItem,
  type MemoryUpdateEvent,
  type MemoryUpdateItem,
  type PersonalTask,
  parseTaskEvents,
  type TaskEvent,
  TaskResyncRequired,
  type TaskSnapshot,
  type WorkRef,
  type WorkRefSummary,
  workRefKey,
} from './task-stream-types';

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

function memoryUpdateEventKey(event: MemoryUpdateEvent): string {
  const itemIds = event.items.map(item => item.id).join(',');
  return `${event.taskId ?? ''}|${event.source}|${event.occurredAt ?? ''}|${itemIds}`;
}

function appendMemoryUpdate(
  existing: MemoryUpdateEvent[] | undefined,
  incoming: MemoryUpdateEvent | undefined,
  event: TaskEvent,
  supersededTaskIds: ReadonlySet<string>,
): MemoryUpdateEvent[] | undefined {
  if (!incoming || !Array.isArray(incoming.items) || incoming.items.length === 0) return existing;
  const normalized: MemoryUpdateEvent = {
    ...incoming,
    taskId: incoming.taskId ?? event.taskId ?? null,
    occurredAt: incoming.occurredAt ?? event.occurredAt ?? null,
  };
  if (normalized.taskId && supersededTaskIds.has(normalized.taskId)) return existing;
  const current = existing ?? [];
  const key = memoryUpdateEventKey(normalized);
  if (current.some(item => memoryUpdateEventKey(item) === key)) return current;
  return [...current, normalized];
}

function pruneSupersededMemoryUpdates(
  existing: MemoryUpdateEvent[] | undefined,
  tasks: readonly PersonalTask[],
): MemoryUpdateEvent[] | undefined {
  if (!existing?.length) return existing;
  const supersededIds = collectSupersededTaskIds(tasks);
  if (supersededIds.size === 0) return existing;
  const filtered = existing.filter(item => !item.taskId || !supersededIds.has(item.taskId));
  return filtered.length === existing.length ? existing : filtered;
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
  if (event.kind === 'title_changed') {
    const nextTitle = typeof event.payload.title === 'string' ? event.payload.title.trim() : '';
    return {
      ...snapshot,
      conversation: {
        ...snapshot.conversation,
        ...(nextTitle ? { title: nextTitle } : {}),
        ...(event.occurredAt ? { updatedAt: event.occurredAt } : {}),
        sequence: event.sequence,
      },
      ...contextUsagePatch,
      sequence: event.sequence,
    };
  }
  if (event.kind === 'memory_updated') {
    const supersededIds = collectSupersededTaskIds(snapshot.tasks);
    const memoryUpdates = appendMemoryUpdate(snapshot.memoryUpdates, event.payload.memoryUpdate, event, supersededIds);
    return {
      ...snapshot,
      conversation: {
        ...snapshot.conversation,
        sequence: event.sequence,
      },
      ...(memoryUpdates !== undefined ? { memoryUpdates } : {}),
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
    const memoryUpdates = pruneSupersededMemoryUpdates(snapshot.memoryUpdates, tasks);
    return {
      ...snapshot,
      conversation: { ...snapshot.conversation, sequence: event.sequence },
      messages,
      tasks,
      references,
      ...(memoryUpdates !== undefined && memoryUpdates !== snapshot.memoryUpdates ? { memoryUpdates } : {}),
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
  const memoryUpdates = pruneSupersededMemoryUpdates(snapshot.memoryUpdates, tasks);
  return {
    ...snapshot,
    conversation: { ...snapshot.conversation, sequence: event.sequence },
    messages,
    tasks,
    references,
    ...(memoryUpdates !== undefined && memoryUpdates !== snapshot.memoryUpdates ? { memoryUpdates } : {}),
    ...resolvedContextUsagePatch,
    sequence: event.sequence,
  };
}
