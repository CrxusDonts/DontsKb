import type { BackendComponents } from '@dontskb/api-client';
import type { PersonalTask } from '../runtime/task-stream';
export type ConversationAttention = BackendComponents['schemas']['AgentConversationAttention'];
/** Derive the selected conversation's hints from the same snapshot rendered in its body. */
export function conversationAttention(tasks: PersonalTask[], now = Date.now()): ConversationAttention[] {
  const active = tasks.filter(task => ['queued', 'running', 'stopping'].includes(task.status));
  const priority = (status: string) => (status === 'running' ? 0 : status === 'stopping' ? 1 : 2);
  active.sort(
    (a, b) =>
      priority(a.status) - priority(b.status) ||
      Date.parse(a.createdAt) - Date.parse(b.createdAt) ||
      a.id.localeCompare(b.id),
  );
  return [
    ...active.map(task => ({
      kind: 'task' as const,
      taskId: task.id,
      proposalId: null,
      title: task.goal.slice(0, 160),
      status: task.status as 'queued' | 'running' | 'stopping',
    })),
    ...tasks
      .filter(task => task.status === 'waiting_confirmation')
      .flatMap(task =>
        task.proposals
          .filter(
            proposal =>
              proposal.status === 'pending' &&
              proposal.goalRevision === task.goalRevision &&
              Date.parse(proposal.expiresAt) > now,
          )
          .map(proposal => ({
            kind: 'approval' as const,
            taskId: task.id,
            proposalId: proposal.id,
            title: proposal.summary,
            status: 'pending' as const,
          })),
      ),
  ];
}
