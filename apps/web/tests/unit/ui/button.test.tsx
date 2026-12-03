import { fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Button } from '@dontskb/ui/kit/button';

describe('Button interaction contract', () => {
  it('prevents another submission while busy without losing the action name', () => {
    const submit = vi.fn((event: React.SubmitEvent<HTMLFormElement>) => event.preventDefault());
    const { rerender } = render(
      <form onSubmit={submit}>
        <Button type="submit" busy>
          保存设置
        </Button>
      </form>,
    );
    const button = screen.getByRole('button', { name: '保存设置' });
    expect(button.querySelector('[data-slot="spinner"]')).toHaveAttribute('aria-hidden', 'true');
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(button);
    expect(submit).not.toHaveBeenCalled();
    rerender(
      <form onSubmit={submit}>
        <Button type="submit">保存设置</Button>
      </form>,
    );
    fireEvent.click(screen.getByRole('button', { name: '保存设置' }));
    expect(button.querySelector('[data-slot="spinner"]')).toBeNull();
    expect(submit).toHaveBeenCalledOnce();
  });

  it('keeps the native focus target and pointer handlers available to editor controls', () => {
    const ref = createRef<HTMLButtonElement>();
    const pointer = vi.fn((event: React.PointerEvent<HTMLButtonElement>) => event.preventDefault());
    render(
      <Button ref={ref} onPointerDown={pointer}>
        插入图片
      </Button>,
    );
    const button = screen.getByRole('button', { name: '插入图片' });
    ref.current?.focus();
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute('type', 'button');
    fireEvent.pointerDown(button);
    expect(pointer).toHaveBeenCalledOnce();
  });
});
