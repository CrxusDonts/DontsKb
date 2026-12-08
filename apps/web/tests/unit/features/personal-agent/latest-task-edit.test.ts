import { describe, expect, it } from 'vitest';
import {
  buildReplaceDraftPayload,
  canEditLatestTask,
  collectSupersededMessageIds,
  collectSupersededTaskIds,
  isSupersededTask,
  taskHasAppliedSideEffects,
} from '../../../../src/features/personal-agent/conversation/latest-task-edit';
import type {
  ConversationMessage,
  MemoryUpdateEvent,
  PersonalTask,
  TaskSnapshot,
} from '../../../../src/features/personal-agent/runtime/task-stream';

function makeTask(overrides: Partial<PersonalTask> = {}): PersonalTask {
  return {
    id: 'task-1',
    conversationId: 'conv-1',
    triggerMessageId: 'msg-1',
    goal: '请总结这篇文章的核心观点',
    goalRevision: 1,
    status: 'completed',
    modelId: 'm-1',
    plan: '',
    answer: '这是总结。',
    toolCalls: 0,
    modelRequests: 1,
    activeMillis: 1200,
    authorization: 1,
    materials: [],
    proposals: [],
    deliveries: [],
    historyTurns: 0,
    historyOmitted: 0,
    createdAt: '2026-12-08T10:00:00Z',
    updatedAt: '2026-12-08T10:00:05Z',
    ...overrides,
  };
}

function makeMessage(overrides: Partial<ConversationMessage> = {}): ConversationMessage {
  return {
    id: 'msg-1',
    conversationId: 'conv-1',
    role: 'user',
    kind: 'user_input',
    content: '请总结这篇文章的核心观点',
    action: 'auto',
    linkedTaskId: 'task-1',
    references: [],
    createdAt: '2026-12-08T10:00:00Z',
    ...overrides,
  };
}

function makeSnapshot(overrides: Partial<TaskSnapshot> = {}): TaskSnapshot {
  const task = makeTask();
  return {
    conversation: {
      id: 'conv-1',
      title: '测试会话',
      sequence: 2,
      attention: [],
      createdAt: '2026-12-08T09:59:00Z',
      updatedAt: '2026-12-08T10:00:05Z',
    },
    messages: [makeMessage()],
    tasks: [task],
    references: [],
    sequence: 2,
    ...overrides,
  };
}

describe('latest-task-edit eligibility and helpers', () => {
  it.each(['completed', 'blocked', 'cancelled', 'waiting_confirmation'] as const)(
    'allows editing the latest visible task in %s status',
    status => {
      const task = makeTask({ status });
      const snapshot = makeSnapshot({ tasks: [task] });
      expect(canEditLatestTask(snapshot, task, false)).toBe(true);
    },
  );

  it.each(['queued', 'running', 'stopping'] as const)('rejects editing a task in %s status', status => {
    const task = makeTask({ status });
    const snapshot = makeSnapshot({ tasks: [task] });
    expect(canEditLatestTask(snapshot, task, false)).toBe(false);
  });

  it('rejects editing when snapshot is missing, local pending exists, or task metadata disqualifies it', () => {
    const task = makeTask();
    const snapshot = makeSnapshot({ tasks: [task] });

    expect(canEditLatestTask(null, task, false)).toBe(false);
    expect(canEditLatestTask(snapshot, task, true)).toBe(false);
    expect(canEditLatestTask(snapshot, makeTask({ conversationId: 'conv-other' }), false)).toBe(false);
    expect(canEditLatestTask(snapshot, makeTask({ triggerMessageId: null }), false)).toBe(false);
    expect(
      canEditLatestTask(
        snapshot,
        makeTask({
          scheduleTrigger: {
            scheduleId: 'sch-1',
            createdByTaskId: 'task-0',
            scheduledFor: '2026-12-08T10:00:00Z',
            instruction: '定时汇总',
          },
        }),
        false,
      ),
    ).toBe(false);
    expect(
      canEditLatestTask(
        snapshot,
        makeTask({
          workflow: { type: 'organize_capture', step: 'draft', captureId: 'cap-1' },
        }),
        false,
      ),
    ).toBe(false);
    expect(canEditLatestTask(snapshot, makeTask({ queueDisposition: 'removed' }), false)).toBe(false);

    const superseded = makeTask({ supersededByTaskId: 'task-2' });
    expect(isSupersededTask(superseded)).toBe(true);
    expect(canEditLatestTask(makeSnapshot({ tasks: [superseded] }), superseded, false)).toBe(false);
  });

  it('rejects editing when external writes are executing or unknown', () => {
    const executingProposalTask = makeTask({
      proposals: [
        {
          id: 'p-1',
          taskId: 'task-1',
          kind: 'document_edit',
          targetId: 'doc-1',
          baseRevision: 1,
          goalRevision: 1,
          status: 'executing',
          summary: '正在保存',
          digest: 'd1',
          expiresAt: '2026-12-08T11:00:00Z',
          updatedAt: '2026-12-08T10:00:02Z',
        },
      ],
    });
    expect(canEditLatestTask(makeSnapshot({ tasks: [executingProposalTask] }), executingProposalTask, false)).toBe(
      false,
    );

    const unknownProposalTask = makeTask({
      proposals: [
        {
          id: 'p-2',
          taskId: 'task-1',
          kind: 'mcp_action',
          targetId: 'conn-1',
          baseRevision: 0,
          goalRevision: 1,
          status: 'unknown',
          summary: '结果未知',
          digest: 'd2',
          expiresAt: '2026-12-08T11:00:00Z',
          updatedAt: '2026-12-08T10:00:02Z',
        },
      ],
    });
    expect(canEditLatestTask(makeSnapshot({ tasks: [unknownProposalTask] }), unknownProposalTask, false)).toBe(false);

    const unknownDeliveryTask = makeTask({
      deliveries: [
        {
          deliveryId: 'd-1',
          kind: 'document_edit',
          label: '报告',
          required: true,
          status: 'unknown',
          ref: null,
          reason: null,
          nextAction: null,
          receiptOperationId: null,
        },
      ],
    });
    expect(canEditLatestTask(makeSnapshot({ tasks: [unknownDeliveryTask] }), unknownDeliveryTask, false)).toBe(false);
  });

  it('allows only the latest visible task and ignores superseded or removed tasks', () => {
    const first = makeTask({ id: 'task-1', createdAt: '2026-12-08T10:00:00Z' });
    const second = makeTask({
      id: 'task-2',
      triggerMessageId: 'msg-2',
      createdAt: '2026-12-08T10:01:00Z',
    });
    const snapshot = makeSnapshot({
      tasks: [first, second],
      messages: [
        makeMessage({ id: 'msg-1', linkedTaskId: 'task-1' }),
        makeMessage({ id: 'msg-2', linkedTaskId: 'task-2', createdAt: '2026-12-08T10:01:00Z' }),
      ],
    });
    expect(canEditLatestTask(snapshot, first, false)).toBe(false);
    expect(canEditLatestTask(snapshot, second, false)).toBe(true);

    // If a newer task is superseded, the preceding visible task becomes editable if it is latest visible.
    const supersededSecond = makeTask({
      ...second,
      supersededByTaskId: 'task-3',
    });
    const third = makeTask({
      id: 'task-3',
      triggerMessageId: 'msg-3',
      createdAt: '2026-12-08T10:02:00Z',
    });
    const afterReplace = makeSnapshot({
      tasks: [first, supersededSecond, third],
      messages: [
        makeMessage({ id: 'msg-1', linkedTaskId: 'task-1' }),
        makeMessage({ id: 'msg-2', linkedTaskId: 'task-2', createdAt: '2026-12-08T10:01:00Z' }),
        makeMessage({ id: 'msg-3', linkedTaskId: 'task-3', createdAt: '2026-12-08T10:02:00Z' }),
      ],
    });
    expect(canEditLatestTask(afterReplace, third, false)).toBe(true);
    expect(canEditLatestTask(afterReplace, supersededSecond, false)).toBe(false);

    // Reject if another non-superseded active/queued task exists.
    const activeOther = makeTask({
      id: 'task-active',
      status: 'running',
      createdAt: '2026-12-08T09:59:00Z',
    });
    expect(canEditLatestTask(makeSnapshot({ tasks: [activeOther, second] }), second, false)).toBe(false);
  });

  it('rejects editing when compaction or standalone visible message occurs after the task, but allows steered tasks and earlier compactions', () => {
    const task = makeTask({
      id: 'task-2',
      triggerMessageId: 'msg-2',
      goalRevision: 2,
      goal: '请总结并附带行动项',
      createdAt: '2026-12-08T10:05:00Z',
      updatedAt: '2026-12-08T10:05:30Z',
    });
    const earlierCompaction = makeMessage({
      id: 'msg-comp-before',
      role: 'system',
      kind: 'compaction_summary',
      content: '较早摘要',
      linkedTaskId: null,
      createdAt: '2026-12-08T10:03:00Z',
    });
    const steerMessage = makeMessage({
      id: 'msg-steer',
      role: 'user',
      kind: 'user_input',
      action: 'steer',
      content: '附带行动项',
      linkedTaskId: 'task-2',
      createdAt: '2026-12-08T10:05:10Z',
    });
    const forkMessage = makeMessage({
      id: 'msg-fork',
      role: 'assistant',
      kind: 'fork_history',
      content: '继承历史',
      linkedTaskId: null,
      createdAt: '2026-12-08T10:09:00Z',
    });
    const allowedSnapshot = makeSnapshot({
      tasks: [task],
      messages: [
        forkMessage,
        earlierCompaction,
        makeMessage({ id: 'msg-2', linkedTaskId: 'task-2', createdAt: '2026-12-08T10:05:00Z' }),
        steerMessage,
      ],
    });
    expect(canEditLatestTask(allowedSnapshot, task, false)).toBe(true);

    // Compaction after the task blocks editing.
    const laterCompaction = makeMessage({
      id: 'msg-comp-after',
      role: 'system',
      kind: 'compaction_summary',
      content: '最新摘要',
      linkedTaskId: null,
      createdAt: '2026-12-08T10:06:00Z',
    });
    expect(
      canEditLatestTask({ ...allowedSnapshot, messages: [...allowedSnapshot.messages, laterCompaction] }, task, false),
    ).toBe(false);

    // Standalone status query/reply after the task blocks editing.
    const statusQuery = makeMessage({
      id: 'msg-status',
      role: 'user',
      kind: 'user_input',
      action: 'status_query',
      content: '进度怎么样了？',
      linkedTaskId: null,
      createdAt: '2026-12-08T10:06:00Z',
    });
    expect(
      canEditLatestTask({ ...allowedSnapshot, messages: [...allowedSnapshot.messages, statusQuery] }, task, false),
    ).toBe(false);
  });

  it('collects superseded task ids and all associated trigger and linked message ids', () => {
    const oldTask = makeTask({ id: 't-old', triggerMessageId: 'm-old-trigger', supersededByTaskId: 't-new' });
    const newTask = makeTask({ id: 't-new', triggerMessageId: 'm-new-trigger' });
    const messages = [
      makeMessage({ id: 'm-old-trigger', linkedTaskId: 't-old' }),
      makeMessage({ id: 'm-old-steer', action: 'steer', linkedTaskId: 't-old' }),
      makeMessage({ id: 'm-new-trigger', linkedTaskId: 't-new' }),
      makeMessage({ id: 'm-standalone', linkedTaskId: null }),
    ];
    expect(collectSupersededTaskIds([oldTask, newTask])).toEqual(new Set(['t-old']));
    expect(collectSupersededMessageIds([oldTask, newTask], messages)).toEqual(
      new Set(['m-old-trigger', 'm-old-steer']),
    );
  });

  it('detects applied side effects from proposals, created schedules, and unrevoked memory updates', () => {
    const cleanTask = makeTask();
    expect(taskHasAppliedSideEffects(cleanTask, 0, [])).toBe(false);

    const appliedProposalTask = makeTask({
      proposals: [
        {
          id: 'p-1',
          taskId: 'task-1',
          kind: 'document_edit',
          targetId: 'doc-1',
          baseRevision: 1,
          goalRevision: 1,
          status: 'applied',
          summary: '已更新文章',
          digest: 'd1',
          expiresAt: '2026-12-08T11:00:00Z',
          updatedAt: '2026-12-08T10:00:03Z',
        },
      ],
    });
    expect(taskHasAppliedSideEffects(appliedProposalTask, 0, [])).toBe(true);
    expect(taskHasAppliedSideEffects(cleanTask, 1, [])).toBe(true);

    const memEvents: MemoryUpdateEvent[] = [
      {
        taskId: 'task-1',
        source: 'tool',
        items: [{ id: 'mem-1', topic: '习惯', content: '使用中文', revision: 1, action: 'saved', revoked: false }],
      },
    ];
    expect(taskHasAppliedSideEffects(cleanTask, 0, memEvents)).toBe(true);

    const revokedOnly: MemoryUpdateEvent[] = [
      {
        taskId: 'task-1',
        source: 'tool',
        items: [{ id: 'mem-1', topic: '习惯', content: '使用中文', revision: 1, action: 'saved', revoked: true }],
      },
    ];
    expect(taskHasAppliedSideEffects(cleanTask, 0, revokedOnly)).toBe(false);

    const otherTaskMem: MemoryUpdateEvent[] = [
      {
        taskId: 'task-other',
        source: 'tool',
        items: [{ id: 'mem-2', topic: '其他', content: '其他', revision: 1, action: 'saved' }],
      },
    ];
    expect(taskHasAppliedSideEffects(cleanTask, 0, otherTaskMem)).toBe(false);
  });

  it('builds replace draft payload with original content or steered goal and recoverable context refs', () => {
    const trigger = makeMessage({
      content: '原始提问正文',
      sentReferences: [
        {
          purpose: 'context',
          title: '产品路线图',
          ref: { refType: 'document', documentId: 'doc-1', revision: 3 },
        },
        {
          purpose: 'context',
          title: '访谈卡片',
          ref: { refType: 'capture', captureId: 'cap-1', revision: 2 },
        },
        {
          purpose: 'edit_target',
          title: '架构草图.md',
          versionLabel: 'v2',
          ref: {
            refType: 'output',
            sourceTaskId: 'task-0',
            outputId: 'out-1',
            version: 2,
            sha256: 'a'.repeat(64),
            relativePath: 'outputs/arch.md',
          },
        },
      ],
    });
    const unsteered = makeTask({ goal: '后台归一化目标', goalRevision: 1 });
    const draft = buildReplaceDraftPayload(unsteered, trigger, true);
    expect(draft.text).toBe('原始提问正文');
    expect(draft.options?.replaceTask).toEqual({ id: 'task-1', goalRevision: 1, hasSideEffects: true });
    expect(draft.options?.contexts).toEqual([{ id: 'doc-1', title: '产品路线图', revision: 3 }]);
    expect(draft.options?.captures).toEqual([{ id: 'cap-1', title: '访谈卡片', revision: 2 }]);
    expect(draft.options?.targetRef).toEqual(trigger.sentReferences?.[2]?.ref);
    expect(draft.options?.targetRefMeta).toEqual({ title: '架构草图.md', versionLabel: 'v2' });

    const steered = makeTask({
      goal: '原始提问正文\n\n补充：用表格对比',
      goalRevision: 2,
      sourceRef: {
        ref: {
          refType: 'output',
          sourceTaskId: 'task-0',
          outputId: 'out-9',
          version: 1,
          sha256: 'b'.repeat(64),
          relativePath: 'outputs/notes.md',
        },
        title: 'notes.md',
        versionLabel: 'v1',
        goalRevision: 1,
      },
    });
    const steeredDraft = buildReplaceDraftPayload(steered, makeMessage({ content: '原始提问正文' }), false);
    expect(steeredDraft.text).toBe('原始提问正文\n\n补充：用表格对比');
    expect(steeredDraft.options?.replaceTask).toEqual({ id: 'task-1', goalRevision: 2, hasSideEffects: false });
    expect(steeredDraft.options?.targetRef).toEqual(steered.sourceRef?.ref);
    expect(steeredDraft.options?.targetRefMeta).toEqual({ title: 'notes.md', versionLabel: 'v1' });
  });
});
