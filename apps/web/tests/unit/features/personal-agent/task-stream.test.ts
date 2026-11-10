import { describe, expect, it } from 'vitest';
import {
  applyTaskEvent,
  type TaskSnapshot,
  type TaskEvent,
  parseTaskEvents,
  TaskResyncRequired,
  retainActivity,
} from '../../../../src/features/personal-agent/task-stream';

async function* frames(text: string) {
  const data = new TextEncoder().encode(text);
  for (const byte of data) yield new Uint8Array([byte]);
}
const task = {
  id: 't',
  conversationId: 'c',
  goal: '问题',
  goalRevision: 1,
  status: 'running' as const,
  modelId: 'm',
  kind: 'answer' as const,
  requestedKind: 'agent' as const,
  plan: '',
  toolCalls: 0,
  authorization: 1,
  materials: [],
  proposals: [],
  partialText: '',
  modelRequests: 1,
  activeMillis: 1,
  historyTurns: 0,
  historyOmitted: 0,
  createdAt: '2026-11-07T00:00:00Z',
  updatedAt: '2026-11-07T00:00:00Z',
};
const snapshot = {
  conversation: {
    id: 'c',
    title: '对话',
    sequence: 2,
    activeTasks: 1,
    pendingApprovals: 0,
    completedTasks: 0,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
  },
  tasks: [task],
  sequence: 2,
};
const event = {
  schemaVersion: 1 as const,
  eventId: 'event',
  conversationId: 'c',
  taskId: 't',
  sequence: 3,
  occurredAt: task.updatedAt,
  kind: 'message_delta' as const,
  payload: { text: '中文' },
};
describe('personal Agent event protocol', () => {
  it('decodes split UTF8 and CRLF, ignores heartbeat, and keeps complete frames', async () => {
    const values = [];
    for await (const value of parseTaskEvents(
      frames(
        `event: heartbeat\r\ndata: {"sequence":2}\r\n\r\nevent: message_delta\r\ndata: ${JSON.stringify(event)}\r\n\r\n`,
      ),
      'c',
    ))
      values.push(value);
    expect(values).toEqual([event]);
  });
  it('deduplicates sequences and refuses gaps or another conversation', () => {
    const next = applyTaskEvent(snapshot, event);
    expect(next.tasks[0]?.partialText).toBe('中文');
    expect(next.sequence).toBe(3);
    expect(applyTaskEvent(next, event)).toBe(next);
    expect(() => applyTaskEvent(snapshot, { ...event, sequence: 4 })).toThrow(TaskResyncRequired);
    expect(() => applyTaskEvent(snapshot, { ...event, conversationId: 'other' })).toThrow(TaskResyncRequired);
  });
  it('final result replaces provisional output and cannot be overwritten by old deltas', () => {
    const result = {
      ...event,
      kind: 'result' as const,
      payload: { task: { ...task, status: 'completed' as const, answer: '正式答案' } },
    };
    const next = applyTaskEvent(snapshot, result);
    expect(next.tasks[0]?.answer).toBe('正式答案');
    expect(applyTaskEvent(next, event)).toBe(next);
  });
  it('rejects malformed or unbounded events instead of accepting an unknown cursor', async () => {
    await expect(async () => {
      for await (const _ of parseTaskEvents(frames('event: task\ndata: {}\n\n'), 'c')) {
      }
    }).rejects.toThrow(TaskResyncRequired);
    await expect(async () => {
      for await (const _ of parseTaskEvents(
        (async function* () {
          yield new TextEncoder().encode(`data: ${'x'.repeat(200000)}\n\n`);
        })(),
        'c',
      )) {
      }
    }).rejects.toThrow(TaskResyncRequired);
  });
});

it('rejects retired kind_resolved events even with a valid task snapshot', async () => {
  for (const payload of [{ kind: 'edit' }, { task }]) {
    await expect(async () => {
      for await (const _ of parseTaskEvents(
        frames(`event: kind_resolved\ndata: ${JSON.stringify({ ...event, kind: 'kind_resolved', payload })}\n\n`),
        'c',
      )) {
        /* Consume the stream to validate the frame. */
      }
    }).rejects.toThrow(TaskResyncRequired);
  }
});

it('parses thinking deltas and appends them in order without changing task fields', async () => {
  const thinking: TaskEvent = { ...event, kind: 'thinking_delta', payload: { text: '先读材料。' } };
  const values = [];
  for await (const value of parseTaskEvents(
    frames(`event: thinking_delta\ndata: ${JSON.stringify(thinking)}\n\n`),
    'c',
  ))
    values.push(value);
  expect(values).toEqual([thinking]);
  const next = applyTaskEvent(snapshot, thinking);
  expect(next.tasks[0]).toEqual({ ...task, activityEvents: [thinking] });
  const second = {
    ...thinking,
    eventId: 'second',
    sequence: 4,
    payload: { text: '再准备提案。', task: { ...task, partialText: '不应覆盖' } },
  };
  const last = applyTaskEvent(next, second);
  expect(last.tasks[0]).toEqual({ ...task, activityEvents: [thinking, second] });
  expect(applyTaskEvent(last, second)).toBe(last);
});

it('retains real activity events across task replacements without duplicating replayed events', () => {
  const base = {
    conversation: { id: 'c' },
    sequence: 0,
    tasks: [{ id: 't', conversationId: 'c', goalRevision: 1 }],
  } as TaskSnapshot;
  const event = {
    schemaVersion: 1,
    eventId: 'a',
    conversationId: 'c',
    taskId: 't',
    sequence: 1,
    occurredAt: '',
    kind: 'activity',
    payload: { task: { ...base.tasks[0], currentAction: 'search_knowledge' } },
  } as TaskEvent;
  const next = applyTaskEvent(base, event);
  expect(next.tasks[0]?.activityEvents).toEqual([event]);
  expect(applyTaskEvent(next, event).tasks[0]?.activityEvents).toHaveLength(1);
  const result = applyTaskEvent(next, {
    ...event,
    eventId: 'r',
    sequence: 2,
    kind: 'result',
    payload: { task: { ...base.tasks[0]!, status: 'completed' } },
  });
  expect(result.tasks[0]?.activityEvents).toEqual([event]);
});

it('does not manufacture a task from a thinking event when its task is missing', () => {
  const thinking: TaskEvent = { ...event, kind: 'thinking_delta', payload: { text: '思考', task } };
  expect(() => applyTaskEvent({ ...snapshot, tasks: [] }, thinking)).toThrow(TaskResyncRequired);
});
it('retains thinking through task replacement and snapshot resynchronization without duplicate replay', () => {
  const thinking: TaskEvent = { ...event, kind: 'thinking_delta', payload: { text: '思考' } };
  const next = applyTaskEvent(snapshot, thinking);
  const completed = applyTaskEvent(next, {
    ...event,
    eventId: 'completed',
    sequence: 4,
    kind: 'result',
    payload: { task: { ...task, status: 'completed', answer: '正式回答' } },
  });
  expect(completed.tasks[0]?.activityEvents).toEqual([thinking]);
  const replayed = retainActivity(
    { ...snapshot, sequence: 4, tasks: [{ ...task, activityEvents: [thinking] }] },
    completed,
  );
  expect(replayed.tasks[0]?.activityEvents).toEqual([thinking]);
});
