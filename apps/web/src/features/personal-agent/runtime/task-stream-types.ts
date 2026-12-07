import type { BackendComponents } from '@dontskb/api-client';

export type ConversationMessage = BackendComponents['schemas']['AgentConversationMessage'];
export type DeliveryItem = BackendComponents['schemas']['AgentDeliveryItem'];
export type MemoryUpdateEvent = BackendComponents['schemas']['AgentMemoryUpdateEvent'];
export type MemoryUpdateItem = BackendComponents['schemas']['AgentMemoryUpdateItem'];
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
  'title_changed',
  'memory_updated',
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

const OPTIONAL_TASK_ID_EVENT_KINDS = new Set([
  'message',
  'schedule_changed',
  'approval_mode_changed',
  'reasoning_effort_changed',
  'title_changed',
  'memory_updated',
]);

export function requireMessageIdentity(event: TaskEvent) {
  if (
    (event.kind === 'message_delta' || event.kind === 'message_closed') &&
    (typeof event.payload.messageId !== 'string' || !event.payload.messageId)
  )
    throw new TaskResyncRequired();
}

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
  if (!OPTIONAL_TASK_ID_EVENT_KINDS.has(event.kind) && (typeof event.taskId !== 'string' || !event.taskId))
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
