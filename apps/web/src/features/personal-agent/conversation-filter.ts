import type { PersonalTask } from './task-stream';
export type ConversationFilter = 'all' | 'active' | 'approval' | 'completed';
interface Counts {
  activeTasks: number;
  pendingApprovals: number;
  completedTasks: number;
}
export function matchesConversationFilter(counts: Counts, filter: ConversationFilter) {
  if (filter === 'active') return counts.activeTasks > 0;
  if (filter === 'approval') return counts.pendingApprovals > 0;
  if (filter === 'completed')
    return counts.completedTasks > 0 && counts.activeTasks === 0 && counts.pendingApprovals === 0;
  return true;
}
export function taskCounts(tasks: PersonalTask[]): Counts {
  return {
    activeTasks: tasks.filter(task => ['queued', 'running', 'stopping'].includes(task.status)).length,
    pendingApprovals: tasks.reduce(
      (count, task) =>
        count + task.proposals.filter(p => ['pending', 'executing', 'unknown'].includes(p.status)).length,
      0,
    ),
    completedTasks: tasks.filter(task => task.status === 'completed').length,
  };
}
