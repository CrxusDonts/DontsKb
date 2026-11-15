import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { CaptureDetailPanel } from '../../../../src/features/captures/detail/capture-detail-panel';
import { captureFixture } from './capture-fixture';

it('labels the detail and closes on Escape without consuming IME', () => {
  const close = vi.fn();
  render(
    <CaptureDetailPanel capture={captureFixture()} id="capture-1" onClose={close}>
      <input aria-label="详情输入" />
    </CaptureDetailPanel>,
  );
  const panel = screen.getByRole('complementary', { name: '收集详情' });
  expect(panel).toHaveTextContent('链接');
  expect(panel).toHaveTextContent('未整理');
  expect(screen.queryByRole('link', { name: '在新页面打开' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '关闭详情' })).toBeVisible();
  fireEvent.keyDown(screen.getByLabelText('详情输入'), { key: 'Escape', isComposing: true });
  expect(close).not.toHaveBeenCalled();
  fireEvent.keyDown(panel, { key: 'Escape' });
  expect(close).toHaveBeenCalledOnce();
});

it('uses a back action on the full page and leaves nested dialogs in charge of Escape', () => {
  const close = vi.fn();
  render(
    <CaptureDetailPanel fullPage capture={captureFixture()} id="capture-1" onClose={close}>
      <div role="dialog">
        <input aria-label="嵌套输入" />
      </div>
    </CaptureDetailPanel>,
  );
  expect(screen.getByRole('button', { name: '返回收集箱' })).toBeVisible();
  fireEvent.keyDown(screen.getByLabelText('嵌套输入'), { key: 'Escape' });
  expect(close).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '返回收集箱' }));
  expect(close).toHaveBeenCalledOnce();
});
