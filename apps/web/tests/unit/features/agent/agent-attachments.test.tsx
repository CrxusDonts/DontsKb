import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { AgentAttachments } from '../../../../src/features/agent/agent-attachments';

it('attaches explicitly and restores focus when dismissing the context picker', async () => {
  const user = userEvent.setup();
  const article = vi.fn();
  const file = vi.fn();
  render(<AgentAttachments canAttachArticle disabled={false} onArticle={article} onFile={file} />);
  const trigger = screen.getByRole('button', { name: '附加上下文' });
  await user.click(trigger);
  await user.click(screen.getByRole('button', { name: '＋ 附加当前文章' }));
  expect(article).toHaveBeenCalledTimes(1);
  expect(trigger).toHaveFocus();
  expect(screen.queryByRole('group', { name: '附加内容' })).toBeNull();
  await user.click(trigger);
  await user.keyboard('{Escape}');
  expect(trigger).toHaveFocus();
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  const attachment = new File(['hello'], 'notes.txt', { type: 'text/plain' });
  fireEvent.change(screen.getByLabelText('附加文件'), { target: { files: [attachment] } });
  expect(file).toHaveBeenCalledWith(attachment);
});

it('disables both attachment paths at the context limit', () => {
  render(<AgentAttachments canAttachArticle disabled onArticle={vi.fn()} onFile={vi.fn()} />);
  expect(screen.getByRole('button', { name: '附加上下文' })).toBeDisabled();
  expect(screen.getByLabelText('附加文件')).toBeDisabled();
});
