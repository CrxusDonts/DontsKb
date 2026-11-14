import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { CaptureBatchBar } from '../../../../src/features/captures/workflow/capture-batch-bar';

const props = () => ({
  count: 2,
  archived: false,
  frozen: false,
  append: true,
  onMode: vi.fn(),
  onBatch: vi.fn(),
  onSelectLoaded: vi.fn(),
  onClear: vi.fn(),
});
it('offers direct actions for two selected cards and clears on Escape within the bar', () => {
  const p = props();
  render(<CaptureBatchBar {...p} />);
  expect(screen.getByText('已选 2 张')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '合并成新文章' }));
  expect(p.onMode).toHaveBeenCalledWith('merge');
  fireEvent.click(screen.getByRole('button', { name: '全选已加载' }));
  expect(p.onSelectLoaded).toHaveBeenCalledOnce();
  fireEvent.keyDown(screen.getByRole('button', { name: '归档' }), { key: 'Escape', isComposing: true });
  expect(p.onClear).not.toHaveBeenCalled();
  fireEvent.keyDown(screen.getByRole('button', { name: '归档' }), { key: 'Escape' });
  expect(p.onClear).toHaveBeenCalledOnce();
});
it('offers only restore when any selection is archived and disables all controls when frozen', () => {
  render(<CaptureBatchBar {...props()} archived frozen />);
  const bar = screen.getByRole('group', { name: '批量整理操作' });
  expect(within(bar).queryByRole('button', { name: '合并成新文章' })).toBeNull();
  expect(within(bar).getByRole('button', { name: '恢复选中' })).toBeDisabled();
  for (const button of within(bar).getAllByRole('button')) expect(button).toBeDisabled();
});
