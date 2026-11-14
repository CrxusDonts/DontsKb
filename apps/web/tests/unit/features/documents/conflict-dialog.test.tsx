import { fromMarkdown } from '@dontskb/editor';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { ConflictDialog } from '../../../../src/features/documents/editing/conflict-dialog';
import { RecoveryComparison } from '../../../../src/features/documents/editing/recovery-comparison';

it('switches recovery comparison without changing either snapshot', async () => {
  const local = { title: '本机标题', content: fromMarkdown('本机正文').content, updatedAt: 1 };
  const server = { title: '服务器标题', content: fromMarkdown('服务器正文').content, updatedAt: 2 };
  const original = JSON.stringify({ local, server });
  render(<RecoveryComparison local={local} server={server} />);
  await userEvent.click(screen.getByRole('radio', { name: '差异' }));
  expect(screen.getByLabelText('本机草稿差异')).toHaveTextContent('服务器标题');
  expect(screen.getByLabelText('本机草稿差异')).toHaveTextContent('本机标题');
  await userEvent.click(screen.getByRole('radio', { name: '全文' }));
  for (const label of ['本设备未同步的修改', '服务器已保存版本']) {
    expect(screen.getByRole('textbox', { name: `${label}只读预览` })).toHaveAttribute('contenteditable', 'false');
  }
  expect(JSON.stringify({ local, server })).toBe(original);
});

it.each(['将本机修改另存为新页面', '放弃本机草稿，使用服务器版本', '稍后处理'])(
  'only runs the chosen conflict action: %s',
  async name => {
    const actions = [vi.fn(), vi.fn(), vi.fn()];
    render(<ConflictDialog onKeepCopy={actions[0]!} onUseServer={actions[1]!} onLater={actions[2]!} />);
    const dialog = screen.getByRole('dialog', { name: '保存冲突' });
    const buttons = within(dialog)
      .getAllByRole('button')
      .filter(button => button.textContent !== '');
    expect(buttons.map(button => button.textContent)).toEqual([
      '将本机修改另存为新页面',
      '放弃本机草稿，使用服务器版本',
      '稍后处理',
    ]);
    await userEvent.click(within(dialog).getByRole('button', { name }));
    actions.forEach((action, index) =>
      expect(action).toHaveBeenCalledTimes(index === buttons.findIndex(b => b.textContent === name) ? 1 : 0),
    );
  },
);

it('cannot dismiss or choose another version while conflict resolution is busy', async () => {
  const onLater = vi.fn();
  render(<ConflictDialog busy onKeepCopy={vi.fn()} onUseServer={vi.fn()} onLater={onLater} />);
  await userEvent.keyboard('{Escape}');
  expect(screen.getByRole('dialog', { name: '保存冲突' })).toBeVisible();
  expect(screen.getByRole('button', { name: '稍后处理' })).toBeDisabled();
  expect(onLater).not.toHaveBeenCalled();
});
