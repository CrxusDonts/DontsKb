import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

import { CurrentDocumentTrashAction } from '../../../../src/features/trash/current-document-trash-action';
import { deferred } from '../../../support/deferred';

it('offers trash directly inside the shell menu and preserves confirmation and focus', async () => {
  const trash = vi.fn();
  render(<CurrentDocumentTrashAction inline title="项目说明" beforeTrash={vi.fn()} trash={trash} />);
  expect(screen.queryByRole('button', { name: '页面操作' })).not.toBeInTheDocument();
  const trigger = screen.getByRole('button', { name: '移入回收站' });
  await userEvent.click(trigger);
  expect(screen.getByRole('dialog', { name: '将页面移入回收站' })).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: '取消' }));
  expect(trash).not.toHaveBeenCalled();
  expect(trigger).toHaveFocus();
});

it('asks for confirmation, saves first, and ignores duplicate trash submissions', async () => {
  const gate = deferred<void>();
  const calls: string[] = [];
  const beforeTrash = vi.fn(async () => {
    calls.push('save');
  });
  const trash = vi.fn(async () => {
    calls.push('trash');
    await gate.promise;
  });
  render(<CurrentDocumentTrashAction title="项目说明" beforeTrash={beforeTrash} trash={trash} />);
  const user = userEvent.setup();

  await user.click(screen.getByRole('button', { name: '页面操作' }));
  await user.click(screen.getByRole('menuitem', { name: '移入回收站' }));
  expect(screen.getByRole('dialog', { name: '将页面移入回收站' })).toBeVisible();
  expect(trash).not.toHaveBeenCalled();

  const confirm = screen.getByRole('button', { name: '确认移入回收站' });
  await act(async () => {
    confirm.click();
    confirm.click();
  });

  await waitFor(() => expect(beforeTrash).toHaveBeenCalledTimes(1));
  expect(trash).toHaveBeenCalledTimes(1);
  expect(calls).toEqual(['save', 'trash']);
  expect(confirm).toBeDisabled();
  const dialog = screen.getByRole('dialog', { name: '将页面移入回收站' });
  expect(dialog).toHaveFocus();
  await user.tab();
  expect(dialog).toHaveFocus();
  gate.resolve();
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '将页面移入回收站' })).not.toBeInTheDocument());
});

it('cancels without saving or deleting and restores focus to the page action', async () => {
  const beforeTrash = vi.fn();
  const trash = vi.fn();
  render(<CurrentDocumentTrashAction title="项目说明" beforeTrash={beforeTrash} trash={trash} />);
  const user = userEvent.setup();
  const trigger = screen.getByRole('button', { name: '页面操作' });

  await user.click(trigger);
  await user.click(screen.getByRole('menuitem', { name: '移入回收站' }));
  await user.click(screen.getByRole('button', { name: '取消' }));

  expect(beforeTrash).not.toHaveBeenCalled();
  expect(trash).not.toHaveBeenCalled();
  expect(trigger).toHaveFocus();
});

it('keeps the confirmation open with a retryable error when save protection blocks trash', async () => {
  const beforeTrash = vi.fn(async () => {
    throw new Error('页面可能已在另一个标签页移入回收站；本地草稿仍保留在此设备。');
  });
  const trash = vi.fn();
  render(<CurrentDocumentTrashAction title="项目说明" beforeTrash={beforeTrash} trash={trash} />);
  const user = userEvent.setup();

  await user.click(screen.getByRole('button', { name: '页面操作' }));
  await user.click(screen.getByRole('menuitem', { name: '移入回收站' }));
  await user.click(screen.getByRole('button', { name: '确认移入回收站' }));

  expect(await screen.findByRole('alert')).toHaveTextContent('本地草稿仍保留');
  expect(trash).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: '确认移入回收站' })).toBeEnabled();
});

it('keeps a primary pointer action mounted through the WebKit-style mouse focus sequence', async () => {
  render(<CurrentDocumentTrashAction title="项目说明" beforeTrash={vi.fn()} trash={vi.fn()} />);
  const trigger = screen.getByRole('button', { name: '页面操作' });
  await userEvent.click(trigger);
  const item = screen.getByRole('menuitem', { name: '移入回收站' });

  fireEvent.mouseDown(item, { button: 0 });
  fireEvent.click(item);

  expect(screen.getByRole('dialog', { name: '将页面移入回收站' })).toBeVisible();
});

it('contains keyboard focus inside the confirmation dialog', async () => {
  render(<CurrentDocumentTrashAction title="项目说明" beforeTrash={vi.fn()} trash={vi.fn()} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: '页面操作' }));
  await user.click(screen.getByRole('menuitem', { name: '移入回收站' }));
  const confirm = screen.getByRole('button', { name: '确认移入回收站' });
  const cancel = screen.getByRole('button', { name: '取消' });

  expect(confirm).toHaveFocus();
  await user.tab();
  expect(cancel).toHaveFocus();
  await user.tab({ shift: true });
  expect(confirm).toHaveFocus();
});

it('focuses the page menu and restores the trigger when Escape closes it', async () => {
  render(<CurrentDocumentTrashAction title="项目说明" beforeTrash={vi.fn()} trash={vi.fn()} />);
  const user = userEvent.setup();
  const trigger = screen.getByRole('button', { name: '页面操作' });

  await user.click(trigger);
  expect(screen.getByRole('menuitem', { name: '移入回收站' })).toHaveFocus();
  await user.keyboard('{Escape}');

  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
});
