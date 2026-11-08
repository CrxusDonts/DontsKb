import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { MobileNav } from '../../../../src/features/shell/mobile-nav';
const capability = vi.hoisted(() => ({ enabled: true }));
vi.mock('../../../../src/app/capabilities', () => ({ personalAgentEnabled: () => capability.enabled }));
beforeEach(() => {
  capability.enabled = true;
});
it('shows four accessible targets with one current area and guarded navigation', () => {
  const navigate = vi.fn(),
    search = vi.fn();
  render(<MobileNav active="captures" onNavigate={navigate} onSearch={search} />);
  const nav = screen.getByRole('navigation', { name: '主导航' });
  expect(within(nav).getAllByRole('link')).toHaveLength(3);
  expect(screen.getByRole('link', { name: '收集箱' })).toHaveAttribute('aria-current', 'page');
  fireEvent.click(screen.getByRole('link', { name: '知识库' }));
  expect(navigate).toHaveBeenCalledWith('/');
  fireEvent.click(screen.getByRole('button', { name: '搜索' }));
  expect(search).toHaveBeenCalledOnce();
});
it('hides Agent when disabled and marks search as current while open', () => {
  capability.enabled = false;
  render(<MobileNav active="search" onNavigate={vi.fn()} onSearch={vi.fn()} />);
  expect(screen.queryByRole('link', { name: 'Agent' })).not.toBeInTheDocument();
  expect(screen.getAllByRole('link')).toHaveLength(2);
  expect(screen.getByRole('button', { name: '搜索' })).toHaveAttribute('aria-current', 'page');
});
