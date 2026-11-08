import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AgentHistory } from '../../../../src/features/personal-agent/agent-history';

it('groups by local calendar day, sorts recent first, and shows each pending count', () => {
  const now = new Date(2026, 10, 9, 12);
  const conversations = [0, 1, 4, 12]
    .map((days, i) => ({
      id: String(i),
      title: `对话${i}`,
      pendingApprovals: i === 0 ? 2 : 0,
      activeTasks: 0,
      completedTasks: 0,
      sequence: 0,
      createdAt: new Date(2026, 10, 9 - days, 8).toISOString(),
      updatedAt: new Date(2026, 10, 9 - days, 8).toISOString(),
    }))
    .reverse();
  const select = vi.fn(),
    create = vi.fn();
  render(<AgentHistory conversations={conversations} selectedId="0" onSelect={select} onCreate={create} now={now} />);
  for (const group of ['今天', '昨天', '过去 7 天', '更早']) expect(screen.getByText(group)).toBeVisible();
  expect(screen.getByLabelText('2 条待确认')).toHaveTextContent('2');
  expect(screen.getByRole('button', { name: /对话0/ })).toHaveAttribute('aria-current', 'page');
  fireEvent.click(screen.getByRole('button', { name: /对话1/ }));
  expect(select).toHaveBeenCalledWith('1');
  fireEvent.click(screen.getByRole('button', { name: '新对话' }));
  expect(create).toHaveBeenCalledOnce();
});
