import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { MobileNav } from '../../../../src/features/shell/mobile-nav';

it('shows five accessible targets with one current area and guarded navigation', () => {
  const navigate = vi.fn(),
    search = vi.fn();
  render(<MobileNav active="captures" onNavigate={navigate} onSearch={search} />);
  const nav = screen.getByRole('navigation', { name: '主导航' });
  expect(within(nav).getAllByRole('link')).toHaveLength(4);
  expect(screen.getByRole('link', { name: '收集箱' })).toHaveAttribute('aria-current', 'page');
  fireEvent.click(screen.getByRole('link', { name: '知识库' }));
  expect(navigate).toHaveBeenCalledWith('/');
  fireEvent.click(screen.getByRole('button', { name: '搜索' }));
  expect(search).toHaveBeenCalledOnce();
});
it('keeps Agent visible and marks search as current while open', () => {
  render(<MobileNav active="search" onNavigate={vi.fn()} onSearch={vi.fn()} />);
  expect(screen.getByRole('link', { name: 'Agent' })).toBeVisible();
  expect(screen.getAllByRole('link')).toHaveLength(4);
  expect(screen.getByRole('button', { name: '搜索' })).toHaveAttribute('aria-current', 'page');
});
