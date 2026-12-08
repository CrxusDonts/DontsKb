import { describe, expect, it } from 'vitest';
import {
  applyTaskEvent,
  markMemoryItemRevoked,
  mergeCompactionReceipt,
  mergeMessageReceipt,
  type PersonalTask,
  parseTaskEvents,
  retainActivity,
  type TaskEvent,
  TaskResyncRequired,
  type TaskSnapshot,
  type WorkRef,
} from '../../../../src/features/personal-agent/runtime/task-stream';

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
  plan: '',
  toolCalls: 0,
  authorization: 1,
  materials: [],
  proposals: [],
  deliveries: [],
  modelRequests: 1,
  activeMillis: 1,
  historyTurns: 0,
  historyOmitted: 0,
  createdAt: '2026-11-07T00:00:00Z',
  updatedAt: '2026-11-07T00:00:00Z',
};
const snapshot: TaskSnapshot = {
  conversation: {
    id: 'c',
    title: '对话',
    sequence: 2,
    attention: [],
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
  },
  messages: [],
  tasks: [task],
  references: [],
  sequence: 2,
};
const event = {
  schemaVersion: 2 as const,
  eventId: 'event',
  conversationId: 'c',
  taskId: 't',
  sequence: 3,
  occurredAt: task.updatedAt,
  kind: 'message_delta' as const,
  payload: { messageId: 'live', text: '中文' },
};

it.each<[WorkRef, WorkRef]>([
  [
    { refType: 'document', documentId: 'doc', revision: 1 },
    { refType: 'document', documentId: 'doc', revision: 2 },
  ],
  [
    { refType: 'capture', captureId: 'card', revision: 1 },
    { refType: 'capture', captureId: 'card', revision: 2 },
  ],
  [
    { refType: 'output', sourceTaskId: 't', outputId: 'out', version: 1 },
    { refType: 'output', sourceTaskId: 't', outputId: 'out', version: 2 },
  ],
])('keeps distinct versions when a later reference arrives for %j', (first, second) => {
  const initial = { ref: first, title: '第一次登记的标题', goalRevision: 1 };
  const incoming = { ref: second, title: '新版标题', goalRevision: 1 };
  const refreshed = { ...initial, title: '旧版标题' };
  const next = applyTaskEvent(
    { ...snapshot, references: [initial] },
    {
      ...event,
      payload: { ...event.payload, reference: incoming },
    },
  );
  const updated = applyTaskEvent(next, {
    ...event,
    sequence: event.sequence + 1,
    payload: { ...event.payload, reference: refreshed },
  });
  expect(updated.references).toEqual(expect.arrayContaining([incoming, refreshed]));
  expect(updated.references).toHaveLength(2);
});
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
    expect(next.tasks[0]?.currentText).toBe('中文');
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
    payload: { text: '再准备提案。', task: { ...task, currentText: '不应覆盖' } },
  };
  const last = applyTaskEvent(next, second);
  expect(last.tasks[0]).toEqual({ ...task, activityEvents: [thinking, second] });
  expect(applyTaskEvent(last, second)).toBe(last);
});

it('retains real activity events across task replacements without duplicating replayed events', () => {
  const base = {
    conversation: { id: 'c' },
    sequence: 0,
    messages: [],
    references: [],
    tasks: [{ id: 't', conversationId: 'c', goalRevision: 1, deliveries: [] }],
  } as unknown as TaskSnapshot;
  const event = {
    schemaVersion: 2,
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

it('replays sandbox events by sequence without falling back to resync', async () => {
  for (const kind of ['sandbox_state', 'workspace_checkpointed'] as const) {
    const value: TaskEvent = {
      ...event,
      kind,
      payload: {
        task: {
          ...task,
          sandbox: {
            status: 'closed',
            outcome: null,
            resumable: true,
            deadline: null,
            executionStatus: 'succeeded',
          },
        },
      },
    };
    const received: TaskEvent[] = [];
    for await (const parsed of parseTaskEvents(frames(`event: ${kind}\ndata: ${JSON.stringify(value)}\n\n`), 'c'))
      received.push(parsed);
    expect(received).toEqual([value]);
    expect(applyTaskEvent(snapshot, value).tasks[0]?.sandbox?.resumable).toBe(true);
  }
});

it('continues the current response and replays execution summaries without a task replacement', () => {
  const fresh = { ...snapshot, tasks: [{ ...task, currentMessageId: 'live', currentText: '' }] };
  const next = applyTaskEvent(fresh, event);
  expect(next.tasks[0]?.currentText).toBe('中文');
  const item = {
    id: 'item',
    taskId: 't',
    callId: 'call',
    kind: 'tool' as const,
    name: 'search_knowledge',
    status: 'failed' as const,
    preview: 'MySQL',
    outputPreview: '读取失败',
    durationMillis: 1,
    startedAt: task.createdAt,
    revision: 2,
  };
  const execution: TaskEvent = {
    ...event,
    eventId: 'execution',
    sequence: 4,
    kind: 'activity',
    payload: { executionItem: item },
  };
  const replay = applyTaskEvent(next, execution);
  expect(replay.tasks[0]?.activityEvents?.at(-1)?.payload.executionItem?.status).toBe('failed');
  expect(applyTaskEvent(replay, execution)).toBe(replay);
  expect(() =>
    applyTaskEvent(next, { ...execution, payload: { executionItem: { ...item, taskId: 'other' } } }),
  ).toThrow(TaskResyncRequired);
});

it('merges snapshot history and later closed messages by identity', () => {
  const base = {
    ...snapshot,
    tasks: [
      {
        ...task,
        currentMessageId: 'live',
        currentText: '前',
        messageHistory: { snapshotSequence: 2, items: [{ id: 'old', text: '旧消息' }], nextCursor: 'cursor' },
      },
    ],
  };
  const next = applyTaskEvent(base, { ...event, payload: { messageId: 'live', text: '后' } });
  expect(next.tasks[0]?.currentText).toBe('前后');
  const closed = applyTaskEvent(next, {
    ...event,
    sequence: 4,
    eventId: 'close',
    kind: 'message_closed',
    payload: { messageId: 'live' },
  });
  expect(closed.tasks[0]?.currentMessageId).toBeUndefined();
  expect(closed.tasks[0]?.closedMessages).toEqual([{ id: 'live', text: '前后' }]);
  const activity = applyTaskEvent(closed, {
    ...event,
    sequence: 5,
    eventId: 'activity',
    kind: 'activity',
    payload: { task: { ...task } },
  });
  expect(activity.tasks[0]?.messageHistory?.items).toEqual([{ id: 'old', text: '旧消息' }]);
  expect(activity.tasks[0]?.closedMessages).toEqual([{ id: 'live', text: '前后' }]);
});

it('accepts message-closed SSE frames as part of the ordered protocol', async () => {
  const closed = { ...event, kind: 'message_closed', payload: { messageId: 'message' } };
  const values = [];
  for await (const value of parseTaskEvents(frames(`event: message_closed\ndata: ${JSON.stringify(closed)}\n\n`), 'c'))
    values.push(value);
  expect(values).toEqual([closed]);
});

it('requires a current message identity instead of accepting legacy text-only deltas', async () => {
  const old = { ...event, payload: { text: 'old' } };
  expect(() => applyTaskEvent(snapshot, old)).toThrow(TaskResyncRequired);
  await expect(async () => {
    for await (const _ of parseTaskEvents(frames(`event: message_delta\ndata: ${JSON.stringify(old)}\n\n`), 'c')) {
    }
  }).rejects.toThrow(TaskResyncRequired);
});

it('distinguishes a valid identified delta, a sequence gap and a missing identity', async () => {
  expect(applyTaskEvent(snapshot, event).tasks[0]?.currentText).toBe('中文');
  const gap = { ...event, sequence: event.sequence + 1 };
  expect(gap.payload.messageId).toBe('live');
  expect(() => applyTaskEvent(snapshot, gap)).toThrow(TaskResyncRequired);
  const missingIdentity = { ...event, payload: { text: '中文' } };
  expect(missingIdentity.sequence).toBe(snapshot.sequence + 1);
  expect(() => applyTaskEvent(snapshot, missingIdentity)).toThrow(TaskResyncRequired);
  await expect(async () => {
    for await (const _ of parseTaskEvents(
      frames(`event: message_delta\ndata: ${JSON.stringify(missingIdentity)}\n\n`),
      'c',
    )) {
    }
  }).rejects.toThrow(TaskResyncRequired);
});

it('preserves object identity for unchanged historical tasks during streaming updates', () => {
  const historyActivity: TaskEvent = {
    ...event,
    eventId: 'hist-activity',
    taskId: 'history',
    sequence: 1,
    kind: 'thinking_delta',
    payload: { text: '历史思考' },
  };
  const historyTask = {
    ...task,
    id: 'history',
    status: 'completed' as const,
    answer: '历史回答',
    activityEvents: [historyActivity],
  };
  const streamingTask = {
    ...task,
    id: 'live-task',
    status: 'running' as const,
    currentMessageId: 'live',
    currentText: '第一段',
  };
  const initial: TaskSnapshot = {
    ...snapshot,
    sequence: 2,
    tasks: [historyTask, streamingTask],
  };
  const afterDelta = applyTaskEvent(initial, {
    ...event,
    taskId: 'live-task',
    sequence: 3,
    payload: { messageId: 'live', text: '第二段' },
  });
  const retained = retainActivity(afterDelta, initial);

  expect(retained.tasks[0]).toBe(historyTask);
  expect(retained.tasks[0]?.activityEvents).toBe(historyTask.activityEvents);
  expect(retained.tasks[1]).not.toBe(streamingTask);
  expect(retained.tasks[1]?.currentText).toBe('第一段第二段');

  // Even when a fresh snapshot clones a historical task with equivalent fields, reuse the previous reference.
  const { activityEvents: _removed, ...historyWithoutActivity } = historyTask;
  const equivalentClone: TaskSnapshot = {
    ...retained,
    sequence: 4,
    tasks: [historyWithoutActivity, retained.tasks[1]!],
  };
  const merged = retainActivity(equivalentClone, retained);
  expect(merged.tasks[0]).toBe(historyTask);
  expect(merged.tasks[0]?.activityEvents).toBe(historyTask.activityEvents);
});

it('keeps newer closedMessages when multiple message_closed events arrive', () => {
  const base: TaskSnapshot = {
    ...snapshot,
    sequence: 2,
    tasks: [{ ...task, currentMessageId: 'm1', currentText: '第一条' }],
  };
  const closed1 = retainActivity(
    applyTaskEvent(base, {
      ...event,
      eventId: 'c1',
      sequence: 3,
      kind: 'message_closed',
      payload: { messageId: 'm1' },
    }),
    base,
  );
  const delta2 = retainActivity(
    applyTaskEvent(closed1, {
      ...event,
      eventId: 'd2',
      sequence: 4,
      kind: 'message_delta',
      payload: { messageId: 'm2', text: '第二条' },
    }),
    closed1,
  );
  const closed2 = retainActivity(
    applyTaskEvent(delta2, {
      ...event,
      eventId: 'c2',
      sequence: 5,
      kind: 'message_closed',
      payload: { messageId: 'm2' },
    }),
    delta2,
  );

  expect(closed2.tasks[0]?.closedMessages).toEqual([
    { id: 'm1', text: '第一条' },
    { id: 'm2', text: '第二条' },
  ]);
});

it('accepts schemaVersion=2 standalone conversation message events with null taskId and delivery updates', async () => {
  const statusReplyMessage = {
    id: 'msg-status-1',
    conversationId: 'c',
    role: 'assistant' as const,
    kind: 'status_reply' as const,
    content: '当前任务执行中，已读取 2 份访谈材料。',
    action: null,
    linkedTaskId: null,
    targetTaskId: 't',
    targetGoalRevision: 1,
    references: [{ refType: 'task' as const, taskId: 't', goalRevision: 1 }],
    usage: null,
    createdAt: '2026-11-24T00:00:01Z',
  };
  const messageEvent: TaskEvent = {
    schemaVersion: 2,
    eventId: 'ev-msg-3',
    conversationId: 'c',
    taskId: null,
    sequence: 3,
    occurredAt: '2026-11-24T00:00:01Z',
    kind: 'message',
    payload: { message: statusReplyMessage },
  };
  const parsed: TaskEvent[] = [];
  for await (const item of parseTaskEvents(frames(`event: message\ndata: ${JSON.stringify(messageEvent)}\n\n`), 'c')) {
    parsed.push(item);
  }
  expect(parsed).toEqual([messageEvent]);

  const afterMessage = applyTaskEvent(snapshot, messageEvent);
  expect(afterMessage.sequence).toBe(3);
  expect(afterMessage.messages).toEqual([statusReplyMessage]);
  expect(afterMessage.tasks).toBe(snapshot.tasks);

  const deliveryItem = {
    deliveryId: 'del-1',
    kind: 'output' as const,
    label: 'report.md',
    required: true,
    status: 'delivered' as const,
    ref: {
      refType: 'output' as const,
      sourceTaskId: 't',
      outputId: 'out-1',
      version: 1,
      sha256: 'a'.repeat(64),
      relativePath: 'outputs/report.md',
    },
    reason: null,
    nextAction: null,
    receiptOperationId: null,
  };
  const deliveryEvent: TaskEvent = {
    schemaVersion: 2,
    eventId: 'ev-del-4',
    conversationId: 'c',
    taskId: 't',
    sequence: 4,
    occurredAt: '2026-11-24T00:00:02Z',
    kind: 'delivery',
    payload: {
      deliveries: [deliveryItem],
      reference: {
        ref: deliveryItem.ref,
        title: 'report.md',
        versionLabel: 'v1',
        status: 'delivered',
        sourceTaskId: 't',
        goalRevision: 1,
        touchedAt: '2026-11-24T00:00:02Z',
      },
    },
  };
  const afterDelivery = applyTaskEvent(afterMessage, deliveryEvent);
  expect(afterDelivery.sequence).toBe(4);
  expect(afterDelivery.tasks[0]?.deliveries).toEqual([deliveryItem]);
  expect(afterDelivery.references).toHaveLength(1);
  expect(afterDelivery.references[0]?.title).toBe('report.md');

  // Legacy schemaVersion=1 frames must be rejected for resync
  await expect(async () => {
    for await (const _ of parseTaskEvents(
      frames(`event: message_delta\ndata: ${JSON.stringify({ ...event, schemaVersion: 1 })}\n\n`),
      'c',
    )) {
      /* consume */
    }
  }).rejects.toThrow(TaskResyncRequired);
});

it('merges task_created receipt with linked user message without advancing sequence', () => {
  const userMessage = {
    id: 'm',
    conversationId: 'c',
    role: 'user' as const,
    kind: 'user_input' as const,
    content: '消息',
    linkedTaskId: 't-new',
    references: [],
    createdAt: '2026-01-01T00:00:00Z',
    operationId: 'op',
  };
  const task = {
    id: 't-new',
    conversationId: 'c',
    goal: '消息',
    goalRevision: 1,
    status: 'queued',
    modelId: 'm-1',
    modelRequests: 0,
    activeMillis: 0,
    toolCalls: 0,
    materials: [],
    proposals: [],
    deliveries: [],
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  } as unknown as PersonalTask;
  const snapshot = {
    conversation: { id: 'c' },
    sequence: 4,
    messages: [{ ...userMessage, linkedTaskId: null }],
    tasks: [],
  } as unknown as TaskSnapshot;
  const receipt = {
    resolution: 'task_created',
    sequence: 6,
    userMessage,
    task,
  } as unknown as Parameters<typeof mergeMessageReceipt>[1];
  const merged = mergeMessageReceipt(snapshot, receipt);
  expect(merged.messages?.[0]?.linkedTaskId).toBe('t-new');
  expect(merged.tasks.map(item => item.id)).toEqual(['t-new']);
  expect(merged.sequence).toBe(4);
});

it('retains the current delegated tasks across partial events and replaces them on authoritative updates', () => {
  const initial = [{ id: 'child', goal: '读取材料', status: 'running' as const, summary: null }];
  const withChildren = applyTaskEvent(snapshot, {
    ...event,
    kind: 'task',
    payload: { task: { ...task, delegatedTasks: initial } },
  });
  const partial = applyTaskEvent(withChildren, {
    ...event,
    sequence: 4,
    kind: 'task',
    payload: { task },
  });
  expect(partial.tasks[0]?.delegatedTasks).toEqual(initial);
  const finished = [{ ...initial[0]!, status: 'succeeded' as const, summary: '已核实' }];
  const complete = applyTaskEvent(partial, {
    ...event,
    sequence: 5,
    kind: 'result',
    payload: { task: { ...task, delegatedTasks: finished } },
  });
  expect(complete.tasks[0]?.delegatedTasks).toEqual(finished);
  const cleared = applyTaskEvent(complete, {
    ...event,
    sequence: 6,
    kind: 'task',
    payload: { task: { ...task, delegatedTasks: [] } },
  });
  expect(cleared.tasks[0]?.delegatedTasks).toEqual([]);
  const revised = applyTaskEvent(complete, {
    ...event,
    sequence: 6,
    kind: 'task',
    payload: { task: { ...task, goalRevision: 2 } },
  });
  expect(revised.tasks[0]?.delegatedTasks).toBeUndefined();
});

it('advances the conversation sequence for a schedule change without creating a task or message', async () => {
  const notice = { ...event, taskId: null, kind: 'schedule_changed', payload: {} };
  const received = [];
  for await (const item of parseTaskEvents(
    frames('event: schedule_changed\ndata: ' + JSON.stringify(notice) + '\n\n'),
    'c',
  )) {
    received.push(item);
  }
  expect(received).toEqual([notice]);
  const updated = applyTaskEvent(snapshot, received[0]!);
  expect(updated).toEqual({ ...snapshot, sequence: 3, conversation: { ...snapshot.conversation, sequence: 3 } });
});

it('overlays manual compaction receipt without advancing sequence and deduplicates subsequent SSE message', () => {
  const compaction = {
    id: 'comp-1',
    conversationId: 'c',
    messageId: 'msg-comp-1',
    anchorTaskId: 't',
    compactedTurns: 4,
    sourceChars: 12000,
    summaryChars: 800,
    instruction: '保留接口约束',
    summary: '## 阶段交接\n\n已确认 HTTP 协议。',
    createdAt: '2026-12-04T10:10:00Z',
    sequence: 3,
  };
  const overlaid = mergeCompactionReceipt(snapshot, compaction);
  expect(overlaid.sequence).toBe(snapshot.sequence);
  expect(overlaid.messages).toHaveLength(1);
  expect(overlaid.messages[0]).toMatchObject({
    id: 'msg-comp-1',
    role: 'system',
    kind: 'compaction_summary',
    content: compaction.summary,
    compactionMeta: {
      compactedTurns: 4,
      sourceChars: 12000,
      summaryChars: 800,
      instruction: '保留接口约束',
    },
  });

  // Duplicate overlay is a no-op
  expect(mergeCompactionReceipt(overlaid, compaction)).toBe(overlaid);

  // Subsequent SSE message event with same messageId advances sequence and keeps exactly one message
  const afterSse = applyTaskEvent(overlaid, {
    ...event,
    taskId: null,
    sequence: 3,
    kind: 'message',
    payload: {
      message: overlaid.messages[0]!,
    },
  });
  expect(afterSse.sequence).toBe(3);
  expect(afterSse.messages).toHaveLength(1);
  expect(afterSse.messages[0]?.id).toBe('msg-comp-1');
});

it('preserves snapshot.contextUsage across incremental SSE events and retainActivity', () => {
  const usage = {
    usedTokens: 48_000,
    meterMaxTokens: 100_000,
    hardWindowTokens: 128_000,
    triggerTokens: 80_000,
    reservedOutputTokens: 8_000,
    windowSource: 'configured' as const,
    estimationMode: 'exact' as const,
    modelName: 'gpt-5',
    historyTurns: 5,
    historyOmitted: 0,
    compactableTurns: 5,
    canCompact: true,
    compactDisabledReason: null,
    breakdown: {
      systemAndTools: 8_000,
      compactionSummary: 0,
      history: 36_000,
      workingSet: 4_000,
      currentTask: 0,
    },
    lastCompaction: null,
  };
  const withUsage = { ...snapshot, contextUsage: usage };
  const afterEvent = applyTaskEvent(withUsage, {
    ...event,
    sequence: 3,
    kind: 'message_delta',
    payload: { messageId: 'm1', text: '增量回复' },
  });
  expect(afterEvent.contextUsage).toEqual(usage);

  const retained = retainActivity({ ...snapshot, sequence: 4 } as TaskSnapshot, afterEvent);
  expect(retained.contextUsage).toEqual(usage);

  const updatedUsage = { ...usage, usedTokens: 12_000 };
  const replaced = retainActivity({ ...snapshot, sequence: 5, contextUsage: updatedUsage }, afterEvent);
  expect(replaced.contextUsage).toEqual(updatedUsage);
});

it('applies lightweight activity currentAction updates (set and clear) without triggering resync', () => {
  const running = applyTaskEvent(snapshot, {
    ...event,
    eventId: 'act-set',
    sequence: 3,
    kind: 'activity',
    payload: { currentAction: 'search_knowledge' },
  });
  expect(running.sequence).toBe(3);
  expect(running.tasks[0]?.currentAction).toBe('search_knowledge');

  const cleared = applyTaskEvent(running, {
    ...event,
    eventId: 'act-clear',
    sequence: 4,
    kind: 'activity',
    payload: { currentAction: '' },
  });
  expect(cleared.sequence).toBe(4);
  expect(cleared.tasks[0]?.currentAction).toBeUndefined();
});

it('updates snapshot.contextUsage in-place when an SSE message event carries contextUsage', () => {
  const postCompactUsage = {
    usedTokens: 9_200,
    meterMaxTokens: 100_000,
    hardWindowTokens: 128_000,
    triggerTokens: 80_000,
    reservedOutputTokens: 8_000,
    windowSource: 'configured' as const,
    estimationMode: 'exact' as const,
    modelName: 'gpt-5',
    historyTurns: 1,
    historyOmitted: 0,
    compactableTurns: 1,
    canCompact: false,
    compactDisabledReason: 'nothing_to_compact',
    breakdown: {
      systemAndTools: 5_000,
      compactionSummary: 1_200,
      history: 2_000,
      workingSet: 1_000,
      currentTask: 0,
    },
    lastCompaction: null,
  };
  const next = applyTaskEvent(snapshot, {
    ...event,
    eventId: 'msg-usage',
    taskId: null,
    sequence: 3,
    kind: 'message',
    payload: {
      message: {
        id: 'm-compact',
        conversationId: 'c',
        role: 'system',
        kind: 'compaction_summary',
        content: '已压缩上下文',
        references: [],
        createdAt: '2026-04-06T00:01:00Z',
      },
      contextUsage: postCompactUsage,
    },
  });
  expect(next.contextUsage).toEqual(postCompactUsage);
  expect(next.messages).toHaveLength(1);
});

it('updates conversation.approvalMode and updatedAt on approval_mode_changed events', () => {
  const next = applyTaskEvent(snapshot, {
    ...event,
    eventId: 'mode-1',
    taskId: null,
    sequence: 3,
    occurredAt: '2026-04-06T00:02:00Z',
    kind: 'approval_mode_changed',
    payload: { approvalMode: 'bypass' },
  });
  expect(next.conversation.approvalMode).toBe('bypass');
  expect(next.conversation.updatedAt).toBe('2026-04-06T00:02:00Z');
  expect(next.sequence).toBe(3);
});

it('reconciles live contextUsage from active task latestInputTokens and ignores null contextUsage payloads', () => {
  const initialUsage = {
    usedTokens: 2_000,
    meterMaxTokens: 1_000_000,
    hardWindowTokens: 1_000_000,
    triggerTokens: 160_000,
    reservedOutputTokens: 8_000,
    windowSource: 'inferred' as const,
    estimationMode: 'estimated' as const,
    modelName: 'gemini-3-pro',
    historyTurns: 1,
    historyOmitted: 0,
    compactableTurns: 1,
    canCompact: false,
    compactDisabledReason: 'task_active',
    breakdown: {
      systemAndTools: 1_200,
      compactionSummary: 0,
      history: 500,
      workingSet: 200,
      currentTask: 100,
    },
    lastCompaction: null,
  };
  const base: TaskSnapshot = {
    ...snapshot,
    contextUsage: initialUsage,
  };
  const next = applyTaskEvent(base, {
    ...event,
    eventId: 'task-live-usage',
    sequence: 3,
    kind: 'task',
    payload: {
      contextUsage: null as never,
      task: {
        ...task,
        status: 'running',
        executionUsage: {
          modelCharges: 2,
          modelAttempts: 2,
          toolCharges: 1,
          toolAttempts: 1,
          outputTokensUsed: 800,
          outputTokensReserved: 0,
          outputUsageUnknownAttempts: 0,
          inputTokens: 10_000,
          latestInputTokens: 6_400,
        },
      },
    },
  });
  expect(next.contextUsage?.usedTokens).toBe(6_400);
  expect(next.contextUsage?.estimationMode).toBe('exact');
  expect(next.contextUsage?.breakdown.currentTask).toBe(4_500);
});

it('parses and applies reasoning_effort_changed SSE events, treating omitted payload.reasoningEffort as null reset', async () => {
  const setEffortEvent: TaskEvent = {
    ...event,
    eventId: 'effort-1',
    taskId: null,
    sequence: 3,
    occurredAt: '2026-12-05T10:00:00Z',
    kind: 'reasoning_effort_changed',
    payload: { reasoningEffort: 'high' },
  };
  const resetEffortEvent: TaskEvent = {
    ...event,
    eventId: 'effort-2',
    taskId: null,
    sequence: 4,
    occurredAt: '2026-12-05T10:01:00Z',
    kind: 'reasoning_effort_changed',
    payload: {},
  };

  const parsed: TaskEvent[] = [];
  for await (const item of parseTaskEvents(
    frames(
      `event: reasoning_effort_changed\ndata: ${JSON.stringify(setEffortEvent)}\n\nevent: reasoning_effort_changed\ndata: ${JSON.stringify(resetEffortEvent)}\n\n`,
    ),
    'c',
  )) {
    parsed.push(item);
  }
  expect(parsed).toEqual([setEffortEvent, resetEffortEvent]);

  const afterSet = applyTaskEvent(snapshot, parsed[0]!);
  expect(afterSet.conversation.reasoningEffort).toBe('high');
  expect(afterSet.conversation.updatedAt).toBe('2026-12-05T10:00:00Z');
  expect(afterSet.sequence).toBe(3);

  const afterReset = applyTaskEvent(afterSet, parsed[1]!);
  expect(afterReset.conversation.reasoningEffort).toBeNull();
  expect(afterReset.conversation.updatedAt).toBe('2026-12-05T10:01:00Z');
  expect(afterReset.sequence).toBe(4);
});

it('parses and applies title_changed SSE events with null taskId and ignores blank titles', async () => {
  const titleEvent: TaskEvent = {
    ...event,
    eventId: 'title-1',
    taskId: null,
    sequence: 3,
    occurredAt: '2026-12-07T12:00:00Z',
    kind: 'title_changed',
    payload: { title: '  每周项目风险复盘  ' },
  };
  const blankTitleEvent: TaskEvent = {
    ...event,
    eventId: 'title-2',
    taskId: null,
    sequence: 4,
    occurredAt: '2026-12-07T12:01:00Z',
    kind: 'title_changed',
    payload: { title: '   ' },
  };

  const parsed: TaskEvent[] = [];
  for await (const item of parseTaskEvents(
    frames(
      `event: title_changed\ndata: ${JSON.stringify(titleEvent)}\n\nevent: title_changed\ndata: ${JSON.stringify(blankTitleEvent)}\n\n`,
    ),
    'c',
  )) {
    parsed.push(item);
  }
  expect(parsed).toEqual([titleEvent, blankTitleEvent]);

  const renamed = applyTaskEvent(snapshot, parsed[0]!);
  expect(renamed.conversation.title).toBe('每周项目风险复盘');
  expect(renamed.conversation.updatedAt).toBe('2026-12-07T12:00:00Z');
  expect(renamed.sequence).toBe(3);

  const afterBlank = applyTaskEvent(renamed, parsed[1]!);
  expect(afterBlank.conversation.title).toBe('每周项目风险复盘');
  expect(afterBlank.sequence).toBe(4);
});

it('parses and applies memory_updated SSE events, deduplicates replays, and preserves revoked flags on resync', async () => {
  const memEvent1: TaskEvent = {
    ...event,
    eventId: 'mem-1',
    taskId: null,
    sequence: 3,
    occurredAt: '2026-12-07T12:02:00Z',
    kind: 'memory_updated',
    payload: {
      memoryUpdate: {
        taskId: 't',
        source: 'tool',
        occurredAt: '2026-12-07T12:02:00Z',
        items: [
          {
            id: 'm1',
            topic: '周报格式',
            content: '以后写周报先列风险再列进展',
            revision: 1,
            action: 'saved',
            revoked: false,
          },
        ],
      },
    },
  };
  const memEventReplay: TaskEvent = {
    ...memEvent1,
    eventId: 'mem-1-replay',
    sequence: 4,
  };
  const memEventBackground: TaskEvent = {
    ...event,
    eventId: 'mem-2',
    taskId: 't',
    sequence: 5,
    occurredAt: '2026-12-07T12:03:00Z',
    kind: 'memory_updated',
    payload: {
      memoryUpdate: {
        taskId: 't',
        source: 'background',
        occurredAt: '2026-12-07T12:03:00Z',
        items: [
          {
            id: 'm2',
            topic: '代码风格',
            content: '偏好使用严格 TypeScript',
            revision: 2,
            action: 'updated',
          },
        ],
      },
    },
  };
  const memEventEmpty: TaskEvent = {
    ...event,
    eventId: 'mem-empty',
    taskId: null,
    sequence: 6,
    occurredAt: '2026-12-07T12:04:00Z',
    kind: 'memory_updated',
    payload: {
      memoryUpdate: {
        taskId: null,
        source: 'background',
        items: [],
      },
    },
  };

  const parsed: TaskEvent[] = [];
  for await (const item of parseTaskEvents(
    frames(
      [memEvent1, memEventReplay, memEventBackground, memEventEmpty]
        .map(item => `event: memory_updated\ndata: ${JSON.stringify(item)}\n\n`)
        .join(''),
    ),
    'c',
  )) {
    parsed.push(item);
  }
  expect(parsed).toHaveLength(4);

  const s1 = applyTaskEvent(snapshot, parsed[0]!);
  expect(s1.memoryUpdates).toHaveLength(1);
  expect(s1.memoryUpdates?.[0]?.items[0]?.id).toBe('m1');

  // Replayed memory update with same (taskId, source, occurredAt, item ids) is deduplicated.
  const s2 = applyTaskEvent(s1, parsed[1]!);
  expect(s2.memoryUpdates).toHaveLength(1);
  expect(s2.sequence).toBe(4);

  const s3 = applyTaskEvent(s2, parsed[2]!);
  expect(s3.memoryUpdates).toHaveLength(2);
  expect(s3.memoryUpdates?.[1]?.source).toBe('background');

  const s4 = applyTaskEvent(s3, parsed[3]!);
  expect(s4.memoryUpdates).toHaveLength(2);

  // Local revocation persists across subsequent stream merges via retainActivity.
  const revoked = markMemoryItemRevoked(s4, 'm1', 1);
  expect(revoked.memoryUpdates?.[0]?.items[0]?.revoked).toBe(true);
  expect(revoked.memoryUpdates?.[1]?.items[0]?.revoked).toBeUndefined();

  const merged = retainActivity(s4, revoked);
  expect(merged.memoryUpdates?.[0]?.items[0]?.revoked).toBe(true);
  expect(merged.memoryUpdates?.[1]?.items[0]?.revoked).toBeUndefined();
});

it('merges task_replaced receipt by marking supersededByTaskId and removing old task memoryUpdates', () => {
  const oldTask = {
    ...task,
    id: 't-old',
    status: 'waiting_confirmation' as const,
    triggerMessageId: 'm-old',
  } as PersonalTask;
  const keepTask = {
    ...task,
    id: 't-earlier',
    status: 'completed' as const,
    triggerMessageId: 'm-earlier',
  } as PersonalTask;
  const base: TaskSnapshot = {
    ...snapshot,
    sequence: 5,
    tasks: [keepTask, oldTask],
    messages: [
      {
        id: 'm-old',
        conversationId: 'c',
        role: 'user',
        kind: 'user_input',
        content: '旧问题',
        linkedTaskId: 't-old',
        references: [],
        createdAt: '2026-12-08T10:00:00Z',
      },
    ],
    memoryUpdates: [
      {
        taskId: 't-earlier',
        source: 'tool',
        items: [{ id: 'mem-keep', topic: '保留', content: '保留记忆', revision: 1, action: 'saved' }],
      },
      {
        taskId: 't-old',
        source: 'tool',
        items: [{ id: 'mem-drop', topic: '旧轮次', content: '应排除', revision: 1, action: 'saved' }],
      },
    ],
  };
  const newUserMessage = {
    id: 'm-new',
    conversationId: 'c',
    role: 'user' as const,
    kind: 'user_input' as const,
    content: '修改后的问题',
    linkedTaskId: 't-new',
    references: [],
    createdAt: '2026-12-08T10:01:00Z',
    operationId: 'op-replace-1',
  };
  const newTask = {
    ...task,
    id: 't-new',
    status: 'queued' as const,
    goal: '修改后的问题',
    triggerMessageId: 'm-new',
  } as PersonalTask;
  const receipt: Parameters<typeof mergeMessageReceipt>[1] = {
    resolution: 'task_replaced',
    supersededTaskId: 't-old',
    sequence: 8,
    userMessage: newUserMessage,
    assistantMessage: null,
    task: newTask,
  };

  const merged = mergeMessageReceipt(base, receipt);
  expect(merged.sequence).toBe(5);
  const updatedOld = merged.tasks.find(item => item.id === 't-old');
  expect(updatedOld?.supersededByTaskId).toBe('t-new');
  expect(updatedOld?.status).toBe('cancelled');
  expect(merged.tasks.some(item => item.id === 't-new')).toBe(true);
  expect(merged.messages.some(item => item.id === 'm-new')).toBe(true);
  expect(merged.memoryUpdates?.map(item => item.taskId)).toEqual(['t-earlier']);
});

it('handles SSE supersededByTaskId update by pruning old task memoryUpdates and ignoring late ones', () => {
  const oldTask = {
    ...task,
    id: 't-old',
    status: 'completed' as const,
    triggerMessageId: 'm-old',
  } as PersonalTask;
  const base: TaskSnapshot = {
    ...snapshot,
    sequence: 2,
    tasks: [oldTask],
    memoryUpdates: [
      {
        taskId: 't-old',
        source: 'tool',
        items: [{ id: 'mem-old', topic: '旧轮次', content: '旧记忆', revision: 1, action: 'saved' }],
      },
    ],
  };

  const supersededEvent: TaskEvent = {
    ...event,
    eventId: 'ev-superseded',
    taskId: 't-old',
    sequence: 3,
    kind: 'task',
    payload: {
      task: {
        ...oldTask,
        supersededByTaskId: 't-new',
      },
    },
  };

  const afterSuperseded = applyTaskEvent(base, supersededEvent);
  expect(afterSuperseded.sequence).toBe(3);
  expect(afterSuperseded.tasks[0]?.supersededByTaskId).toBe('t-new');
  expect(afterSuperseded.memoryUpdates ?? []).toEqual([]);

  const lateMemoryEvent: TaskEvent = {
    ...event,
    eventId: 'ev-late-mem',
    taskId: 't-old',
    sequence: 4,
    kind: 'memory_updated',
    payload: {
      memoryUpdate: {
        taskId: 't-old',
        source: 'background',
        items: [{ id: 'mem-late', topic: '迟到', content: '不应挂载', revision: 1, action: 'saved' }],
      },
    },
  };
  const afterLateMem = applyTaskEvent(afterSuperseded, lateMemoryEvent);
  expect(afterLateMem.sequence).toBe(4);
  expect(afterLateMem.memoryUpdates ?? []).toEqual([]);
});
