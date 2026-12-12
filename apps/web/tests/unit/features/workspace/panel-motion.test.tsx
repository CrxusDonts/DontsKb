import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ContextPanel } from '../../../../src/features/workspace/panels/context-panel';

afterEach(() => vi.unstubAllGlobals());

it('closes interaction immediately, cancels obsolete exits, and never unmounts a reopened panel', () => {
  const animations: { cancel: ReturnType<typeof vi.fn>; onfinish: (() => void) | null }[] = [];
  const animate = vi.fn(() => {
    const animation = { cancel: vi.fn(), onfinish: null as (() => void) | null };
    animations.push(animation);
    return animation as unknown as Animation;
  });
  const original = HTMLElement.prototype.animate;
  HTMLElement.prototype.animate = animate;
  try {
    const { rerender, container } = render(<ContextPanel onCollapse={() => {}} />);
    rerender(<ContextPanel open={false} onCollapse={() => {}} />);
    const aside = container.querySelector('aside')!;
    expect(aside).toHaveAttribute('inert');
    expect(aside).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByRole('complementary')).toBeNull();
    const oldFinish = animations[1]!.onfinish!;
    rerender(<ContextPanel open onCollapse={() => {}} />);
    expect(animations[1]!.cancel).toHaveBeenCalled();
    act(oldFinish);
    expect(screen.getByRole('complementary')).toBe(aside);
    expect(aside).not.toHaveAttribute('inert');
    rerender(<ContextPanel open={false} onCollapse={() => {}} />);
    act(() => animations.at(-1)!.onfinish!());
    expect(container.querySelector('aside')).toBeNull();
    expect(animate.mock.calls).toHaveLength(4);
  } finally {
    HTMLElement.prototype.animate = original;
  }
});

it('reduced motion removes a closed panel immediately without starting an animation', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const { rerender, container } = render(<ContextPanel onCollapse={() => {}} />);
  rerender(<ContextPanel open={false} onCollapse={() => {}} />);
  expect(container.querySelector('aside')).toBeNull();
});

it('leaves motion to the shell when details are embedded in a drawer or inline panel', () => {
  const animate = vi.fn(() => ({ cancel: vi.fn() }) as unknown as Animation);
  const original = HTMLElement.prototype.animate;
  HTMLElement.prototype.animate = animate;
  try {
    const { rerender, container } = render(<ContextPanel embedded onCollapse={() => {}} />);
    expect(container.querySelector('.context-panel')).not.toBeNull();
    expect(animate).not.toHaveBeenCalled();
    rerender(<ContextPanel embedded open={false} onCollapse={() => {}} />);
    expect(container.querySelector('.context-panel')).toBeNull();
  } finally {
    HTMLElement.prototype.animate = original;
  }
});
