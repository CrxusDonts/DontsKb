import userEvent from '@testing-library/user-event';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { clampImageWidth, ImagePresentationFrame } from '../../../../src/features/assets/image-controls';

describe('image presentation controls', () => {
  it('bounds width and supports presets, keyboard and alignment', async () => {
    const change = vi.fn();
    render(
      <ImagePresentationFrame width={100} alignment="left" editable onChange={change}>
        <img alt="demo" />
      </ImagePresentationFrame>,
    );
    fireEvent.click(screen.getByText('50%'));
    expect(change).toHaveBeenLastCalledWith({ widthPercent: 50 });
    fireEvent.keyDown(screen.getByLabelText('拖动图片右边调整宽度'), { key: 'ArrowLeft' });
    expect(change).toHaveBeenLastCalledWith({ widthPercent: 95 });
    await userEvent.click(screen.getByRole('combobox', { name: '图片对齐' }));
    await userEvent.click(screen.getByRole('option', { name: /^居中$/ }));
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
