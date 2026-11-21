import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { clampImageWidth, ImagePresentationFrame } from '../../../../src/features/assets/image-controls';
import { ZoomableImage } from '../../../../src/features/media/image-viewer';

describe('image presentation controls', () => {
  it('bounds width and supports presets, keyboard and alignment', async () => {
    const change = vi.fn();
    render(
      <ImagePresentationFrame width={100} alignment="left" editable onChange={change}>
        <img alt="demo" />
      </ImagePresentationFrame>,
    );
    await userEvent.click(screen.getByRole('button', { name: '图片设置' }));
    expect(screen.getByRole('dialog', { name: '图片尺寸与对齐' })).toBeVisible();
    fireEvent.click(screen.getByText('50%'));
    expect(change).toHaveBeenLastCalledWith({ widthPercent: 50 });
    fireEvent.keyDown(screen.getByLabelText('拖动图片右边调整宽度'), { key: 'ArrowLeft' });
    expect(change).toHaveBeenLastCalledWith({ widthPercent: 95 });
    await userEvent.click(screen.getByRole('radio', { name: '居中' }));
    expect(change).toHaveBeenLastCalledWith({ alignment: 'center' });
    expect(clampImageWidth(-20)).toBe(20);
    expect(clampImageWidth(500)).toBe(100);
  });
  it('keeps read only presentation without editing controls', () => {
    const { container } = render(
      <ImagePresentationFrame width={50} alignment="right" editable={false} onChange={vi.fn()}>
        <img alt="demo" />
      </ImagePresentationFrame>,
    );
    expect(screen.queryByText('图片设置')).toBeNull();
    expect(container.querySelector('.image-presentation-frame')).toHaveStyle({ width: '50%' });
    expect(container.querySelector('.image-presentation')).toHaveAttribute('data-alignment', 'right');
  });
});

it('previews pointer movement, commits once on release and cancels with Escape', () => {
  vi.stubGlobal('PointerEvent', MouseEvent);
  const change = vi.fn();
  const { container } = render(
    <ImagePresentationFrame width={100} alignment="left" editable onChange={change}>
      <img alt="drag demo" />
    </ImagePresentationFrame>,
  );
  const frame = container.querySelector('.image-presentation-frame');
  const outer = container.querySelector('.image-presentation')!;
  vi.spyOn(outer, 'getBoundingClientRect').mockReturnValue({ width: 400 } as DOMRect);
  const handle = screen.getByLabelText('拖动图片右边调整宽度');
  handle.setPointerCapture = vi.fn();
  handle.hasPointerCapture = () => true;
  handle.releasePointerCapture = vi.fn();
  fireEvent.pointerDown(handle, { button: 0, clientX: 400 });
  fireEvent.pointerMove(handle, { clientX: 200 });
  expect(frame).toHaveStyle({ width: '50%' });
  expect(change).not.toHaveBeenCalled();
  fireEvent.pointerUp(handle, { clientX: 200 });
  expect(change).toHaveBeenCalledExactlyOnceWith({ widthPercent: 50 });
  fireEvent.pointerDown(handle, { button: 0, clientX: 400 });
  fireEvent.pointerMove(handle, { clientX: 100 });
  fireEvent.keyDown(handle, { key: 'Escape' });
  fireEvent.pointerUp(handle, { clientX: 100 });
  expect(change).toHaveBeenCalledTimes(1);
  expect(frame).toHaveStyle({ width: '100%' });
  vi.unstubAllGlobals();
});

it('opens a viewer and returns focus to its trigger after Escape', async () => {
  const overflow = document.body.style.overflow;
  render(<ZoomableImage src="blob:fixture" alt="媒体测试图" onError={() => {}} />);
  const trigger = screen.getByRole('button', { name: '放大查看：媒体测试图' });
  await userEvent.click(trigger);
  expect(screen.getByRole('dialog', { name: '媒体测试图' })).toBeVisible();
  await userEvent.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.body.style.overflow).toBe(overflow);
  await waitFor(() => expect(trigger).toHaveFocus());
});

it('supports direct wheel zoom, double-click zoom toggle, keyboard 0/1 shortcuts, and editor double-click open', async () => {
  const onSelect = vi.fn();
  render(<ZoomableImage src="blob:fixture" alt="手势图表" onSelect={onSelect} onError={() => {}} />);
  const trigger = screen.getByRole('button', { name: '选中图片：手势图表' });
  fireEvent.doubleClick(trigger);
  const dialog = screen.getByRole('dialog', { name: '手势图表' });
  expect(dialog).toBeVisible();

  const canvas = screen.getByLabelText('图片画布，可滚动、缩放或拖动查看');
  const ratio = screen.getByRole('status', { name: '缩放比例' });
  expect(ratio).toHaveTextContent('100%');

  // Direct wheel zoom up (no ctrlKey required)
  fireEvent.wheel(canvas, { deltaY: -100, cancelable: true });
  expect(Number.parseInt(ratio.textContent ?? '0', 10)).toBeGreaterThan(100);

  // Keyboard '0' returns to fit, '1' sets 100%
  fireEvent.keyDown(dialog, { key: '0' });
  expect(screen.getByRole('button', { name: '适应窗口' })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.keyDown(dialog, { key: '1' });
  expect(screen.getByRole('button', { name: '原始大小' })).toHaveAttribute('aria-pressed', 'true');
  expect(ratio).toHaveTextContent('100%');

  // Double-click zooms in, second double-click restores fit
  fireEvent.doubleClick(canvas, { clientX: 120, clientY: 120 });
  expect(Number.parseInt(ratio.textContent ?? '0', 10)).toBeGreaterThan(100);
  fireEvent.doubleClick(canvas, { clientX: 120, clientY: 120 });
  expect(screen.getByRole('button', { name: '适应窗口' })).toHaveAttribute('aria-pressed', 'true');
});
