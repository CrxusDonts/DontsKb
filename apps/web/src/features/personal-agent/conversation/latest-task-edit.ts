import type { AgentDraft, OutputContext, TargetRefMeta } from '../composer/agent-draft-storage';
import type { Attachment } from '../composer/attachment-picker';
import type {
  ConversationMessage,
  MemoryUpdateEvent,
  PersonalTask,
  TaskSnapshot,
  WorkRef,
} from '../runtime/task-stream-types';

const EDITABLE_LATEST_TASK_STATUSES = new Set<PersonalTask['status']>([
  'completed',
  'blocked',
  'cancelled',
  'waiting_confirmation',
]);

const ACTIVE_TASK_STATUSES = new Set<PersonalTask['status']>(['queued', 'running', 'stopping', 'waiting_confirmation']);

const MAX_CONTEXT_ATTACHMENTS = 5;

type TaskWithSuperseded = { supersededByTaskId?: string | null | undefined };

export function isSupersededTask(task: TaskWithSuperseded | null | undefined): boolean {
  return typeof task?.supersededByTaskId === 'string' && task.supersededByTaskId.length > 0;
}

export function isActiveVisibleTask(task: PersonalTask): boolean {
  return !task.queueDisposition && !isSupersededTask(task);
}

export function collectSupersededTaskIds(tasks: readonly PersonalTask[]): Set<string> {
  const ids = new Set<string>();
  for (const task of tasks) {
    if (isSupersededTask(task)) ids.add(task.id);
  }
  return ids;
}

export function collectSupersededMessageIds(
  tasks: readonly PersonalTask[],
  messages: readonly ConversationMessage[],
): Set<string> {
  const supersededTaskIds = collectSupersededTaskIds(tasks);
  const messageIds = new Set<string>();
  if (supersededTaskIds.size === 0) return messageIds;
  for (const task of tasks) {
    if (supersededTaskIds.has(task.id) && task.triggerMessageId) {
      messageIds.add(task.triggerMessageId);
    }
  }
  for (const message of messages) {
    if (message.linkedTaskId && supersededTaskIds.has(message.linkedTaskId)) {
      messageIds.add(message.id);
    }
  }
  return messageIds;
}

function parseTimestamp(value: string | null | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function canEditLatestTask(
  snapshot: TaskSnapshot | null,
  task: PersonalTask,
  hasPendingLocal: boolean,
): boolean {
  if (!snapshot?.conversation?.id || hasPendingLocal) return false;
  if (task.conversationId !== snapshot.conversation.id) return false;
  if (!isActiveVisibleTask(task)) return false;
  if (!task.triggerMessageId || task.scheduleTrigger || task.workflow) return false;
  if (!EDITABLE_LATEST_TASK_STATUSES.has(task.status)) return false;

  if ((task.proposals ?? []).some(proposal => proposal.status === 'executing' || proposal.status === 'unknown')) {
    return false;
  }
  if ((task.deliveries ?? []).some(delivery => delivery.status === 'unknown')) {
    return false;
  }

  for (const other of snapshot.tasks) {
    if (other.id === task.id || !isActiveVisibleTask(other)) continue;
    if (ACTIVE_TASK_STATUSES.has(other.status)) return false;
  }

  const visibleTasks = snapshot.tasks.filter(isActiveVisibleTask);
  const targetIndex = visibleTasks.findIndex(item => item.id === task.id);
  if (targetIndex < 0) return false;

  const targetTime = parseTimestamp(task.createdAt, targetIndex);
  for (let index = 0; index < visibleTasks.length; index++) {
    if (index === targetIndex) continue;
    const other = visibleTasks[index]!;
    const otherTime = parseTimestamp(other.createdAt, index);
    if (otherTime > targetTime || (otherTime === targetTime && index > targetIndex)) {
      return false;
    }
  }

  const lastCompactionTime = snapshot.contextUsage?.lastCompaction?.compactedAt
    ? Date.parse(snapshot.contextUsage.lastCompaction.compactedAt)
    : Number.NaN;
  if (Number.isFinite(lastCompactionTime) && Number.isFinite(Date.parse(task.createdAt))) {
    if (lastCompactionTime >= Date.parse(task.createdAt)) return false;
  }

  const messages = snapshot.messages ?? [];
  const supersededMessageIds = collectSupersededMessageIds(snapshot.tasks, messages);
  const visibleTaskIds = new Set(visibleTasks.map(item => item.id));
  const visibleTriggerIds = new Set<string>();
  for (const item of visibleTasks) {
    if (item.triggerMessageId) visibleTriggerIds.add(item.triggerMessageId);
  }

  const rawTaskTime = Date.parse(task.createdAt);
  for (const message of messages) {
    if (message.kind === 'fork_history') continue;
    if (supersededMessageIds.has(message.id)) continue;
    if (message.id === task.triggerMessageId || message.linkedTaskId === task.id) continue;
    if (visibleTriggerIds.has(message.id)) continue;
    if (message.linkedTaskId && visibleTaskIds.has(message.linkedTaskId)) continue;

    const msgTime = Date.parse(message.createdAt);
    if (!Number.isFinite(msgTime) || !Number.isFinite(rawTaskTime)) continue;
    if (message.kind === 'compaction_summary') {
      if (msgTime >= rawTaskTime) return false;
      continue;
    }
    const msgRank = message.role === 'user' ? 0 : 2;
    if (msgTime > rawTaskTime || (msgTime === rawTaskTime && msgRank > 1)) {
      return false;
    }
  }

  return true;
}

export function taskHasAppliedSideEffects(
  task: PersonalTask,
  createdSchedules = 0,
  memoryUpdates?: readonly MemoryUpdateEvent[],
): boolean {
  if ((task.proposals ?? []).some(proposal => proposal.status === 'applied')) return true;
  if (createdSchedules > 0) return true;
  if (
    (memoryUpdates ?? []).some(event => event.taskId === task.id && event.items.some(item => item.revoked !== true))
  ) {
    return true;
  }
  return false;
}

export function buildReplaceDraftPayload(
  task: PersonalTask,
  triggerMessage?: ConversationMessage,
  hasSideEffects = false,
): AgentDraft {
  const text =
    task.goalRevision > 1 ? task.goal || triggerMessage?.content || '' : (triggerMessage?.content ?? task.goal);

  const contexts: Attachment[] = [];
  const captures: Attachment[] = [];
  const seenContextIds = new Set<string>();
  const seenCaptureIds = new Set<string>();
  let outputContext: OutputContext | undefined;
  let targetRef: WorkRef | undefined;
  let targetRefMeta: TargetRefMeta | undefined;

  for (const item of triggerMessage?.sentReferences ?? []) {
    if (item.purpose === 'edit_target') {
      if (!targetRef) {
        targetRef = item.ref;
        targetRefMeta = {
          title: item.title,
          versionLabel: item.versionLabel ?? null,
        };
      }
      continue;
    }
    if (item.purpose !== 'context') continue;
    if (item.ref.refType === 'document') {
      if (contexts.length + captures.length >= MAX_CONTEXT_ATTACHMENTS) continue;
      if (seenContextIds.has(item.ref.documentId)) continue;
      seenContextIds.add(item.ref.documentId);
      contexts.push({
        id: item.ref.documentId,
        title: item.title,
        ...(item.ref.revision > 0 ? { revision: item.ref.revision } : {}),
      });
    } else if (item.ref.refType === 'capture') {
      if (contexts.length + captures.length >= MAX_CONTEXT_ATTACHMENTS) continue;
      if (seenCaptureIds.has(item.ref.captureId)) continue;
      seenCaptureIds.add(item.ref.captureId);
      captures.push({
        id: item.ref.captureId,
        title: item.title,
        ...(item.ref.revision > 0 ? { revision: item.ref.revision } : {}),
      });
    } else if (item.ref.refType === 'output' && !outputContext) {
      outputContext = {
        ref: item.ref,
        title: item.title,
      };
    }
  }

  if (!targetRef && task.sourceRef) {
    targetRef = task.sourceRef.ref;
    targetRefMeta = {
      title: task.sourceRef.title,
      versionLabel: task.sourceRef.versionLabel ?? null,
    };
  }

  return {
    text,
    inputAssets: [],
    selectedSkills: [],
    options: {
      contexts,
      captures,
      ...(outputContext ? { outputContext } : {}),
      ...(targetRef ? { targetRef, targetRefMeta } : {}),
      replaceTask: {
        id: task.id,
        goalRevision: task.goalRevision,
        hasSideEffects,
      },
    },
  };
}
