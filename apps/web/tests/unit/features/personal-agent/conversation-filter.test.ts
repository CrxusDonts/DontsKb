import { expect, it } from 'vitest';
import { matchesConversationFilter, taskCounts } from '../../../../src/features/personal-agent/conversation-filter';
import type { PersonalTask } from '../../../../src/features/personal-agent/task-stream';

it('filters authoritative counts without treating a finished task as the entire conversation being finished', () => {
  const counts = { activeTasks: 1, pendingApprovals: 1, completedTasks: 2 };
  expect(matchesConversationFilter(counts, 'all')).toBe(true);
  expect(matchesConversationFilter(counts, 'active')).toBe(true);
  expect(matchesConversationFilter(counts, 'approval')).toBe(true);
  expect(matchesConversationFilter(counts, 'completed')).toBe(false);
  expect(matchesConversationFilter({ ...counts, activeTasks: 0, pendingApprovals: 0 }, 'completed')).toBe(true);
});
it('derives the selected conversation filters from the live task snapshot including unknown approvals', () => {
  const tasks = [
    { status: 'completed', proposals: [{ status: 'applied' }] },
    { status: 'blocked', proposals: [{ status: 'unknown' }] },
    { status: 'queued', proposals: [] },
  ] as unknown as PersonalTask[];
  expect(taskCounts(tasks)).toEqual({ activeTasks: 1, pendingApprovals: 1, completedTasks: 1 });
});
