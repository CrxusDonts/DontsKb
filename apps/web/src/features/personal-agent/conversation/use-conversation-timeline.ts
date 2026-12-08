import { useMemo } from 'react';
import type { PendingMessage } from '../runtime/pending-messages';
import {
  type ConversationMessage,
  type PersonalTask,
  type WorkRef,
  type WorkRefSummary,
  workRefKey,
} from '../runtime/task-stream';
import { collectSupersededMessageIds, collectSupersededTaskIds, isSupersededTask } from './latest-task-edit';

const EMPTY_MESSAGES: ConversationMessage[] = [];

export function useConversationTimeline(
  tasks: PersonalTask[],
  messages: ConversationMessage[] = EMPTY_MESSAGES,
  references: WorkRefSummary[] | undefined,
  visiblePending: PendingMessage[],
  queuedTaskIds: ReadonlySet<string>,
) {
  const { standaloneMessages, triggerMessages } = useMemo(() => {
    const supersededMessageIds = collectSupersededMessageIds(tasks, messages);
    const byId = new Map(
      messages
        .filter(message => message.role === 'user' && !supersededMessageIds.has(message.id))
        .map(message => [message.id, message]),
    );
    const triggerMessages = new Map<string, ConversationMessage>();
    const triggerIds = new Set<string>();
    for (const task of tasks) {
      if (isSupersededTask(task)) continue;
      const trigger = task.triggerMessageId ? byId.get(task.triggerMessageId) : undefined;
      if (trigger) {
        triggerMessages.set(task.id, trigger);
        triggerIds.add(trigger.id);
      }
    }
    return {
      standaloneMessages: messages.filter(
        message => !triggerIds.has(message.id) && !supersededMessageIds.has(message.id),
      ),
      triggerMessages,
    };
  }, [messages, tasks]);
  const referencesByKey = useMemo(() => {
    const map = new Map<string, WorkRefSummary>();
    const supersededTaskIds = collectSupersededTaskIds(tasks);
    for (const summary of references ?? []) {
      if (summary.sourceTaskId && supersededTaskIds.has(summary.sourceTaskId)) continue;
      map.set(workRefKey(summary.ref), summary);
    }
    for (const task of tasks) {
      if (isSupersededTask(task)) continue;
      if (task.sourceRef) {
        const key = workRefKey(task.sourceRef.ref);
        if (!map.has(key)) map.set(key, task.sourceRef);
      }
      for (const output of task.workspaceOutputs ?? []) {
        const ref: WorkRef = {
          refType: 'output',
          sourceTaskId: task.id,
          outputId: output.id,
          version: output.version ?? 1,
          sha256: output.sha256,
          relativePath: output.relativePath,
        };
        const key = workRefKey(ref);
        if (!map.has(key)) {
          map.set(key, {
            ref,
            title: output.fileName,
            versionLabel: `v${output.version ?? 1}`,
            status: output.role,
            sourceTaskId: task.id,
            goalRevision: task.goalRevision,
            touchedAt: output.updatedAt,
          });
        }
      }
      for (const delivery of task.deliveries ?? []) {
        if (delivery.ref) {
          const key = workRefKey(delivery.ref);
          if (!map.has(key)) {
            map.set(key, {
              ref: delivery.ref,
              title: delivery.label,
              versionLabel: delivery.ref.refType === 'output' ? `v${delivery.ref.version}` : null,
              status: delivery.status,
              sourceTaskId: task.id,
              goalRevision: task.goalRevision,
              touchedAt: task.updatedAt,
            });
          }
        }
      }
    }
    return map;
  }, [references, tasks]);
  const timelineEntries = useMemo(() => {
    type Entry =
      | { kind: 'task'; id: string; time: number; rank: number; order: number; task: PersonalTask; taskIndex: number }
      | { kind: 'message'; id: string; time: number; rank: number; order: number; message: ConversationMessage }
      | { kind: 'pending'; id: string; time: number; rank: number; order: number; pending: PendingMessage };
    const entries: Entry[] = [
      ...visiblePending.map((pending, index) => ({
        kind: 'pending' as const,
        id: pending.operationId,
        time: Date.parse(pending.createdAt),
        rank: 0,
        order: index,
        pending,
      })),
      ...tasks.flatMap((task, index) => {
        if (task.queueDisposition || isSupersededTask(task) || queuedTaskIds.has(task.id)) return [];

        const parsed = Date.parse(task.createdAt);
        return {
          kind: 'task' as const,
          id: task.id,
          time: Number.isFinite(parsed) ? parsed : index,
          rank: 1,
          order: index,
          task,
          taskIndex: index,
        };
      }),
      ...standaloneMessages.map((message, index) => {
        const parsed = Date.parse(message.createdAt);
        return {
          kind: 'message' as const,
          id: message.id,
          time: Number.isFinite(parsed) ? parsed : tasks.length + index,
          rank: message.kind === 'compaction_summary' ? 3 : message.role === 'user' ? 0 : 2,
          order: index,
          message,
        };
      }),
    ];
    entries.sort((a, b) => {
      // The server orders the inherited prefix by its frozen turn order.
      const aInherited = a.kind === 'message' && a.message.kind === 'fork_history';
      const bInherited = b.kind === 'message' && b.message.kind === 'fork_history';
      if (aInherited || bInherited) return aInherited && bInherited ? a.order - b.order : aInherited ? -1 : 1;
      return a.time - b.time || a.rank - b.rank || a.order - b.order;
    });
    return entries;
  }, [tasks, standaloneMessages, visiblePending, queuedTaskIds]);
  return { timelineEntries, referencesByKey, triggerMessages };
}
