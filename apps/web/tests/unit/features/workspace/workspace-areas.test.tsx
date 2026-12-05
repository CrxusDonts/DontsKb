import { render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AreaNav } from '../../../../src/features/shell/area-nav';
import { MobileNav } from '../../../../src/features/shell/mobile-nav';
import { shellCommands } from '../../../../src/features/shell/shell-commands';

const flags = vi.hoisted(() => ({ mobile: false }));
vi.mock('../../../../src/platform/runtime', () => ({ getPlatform: () => ({ kind: flags.mobile ? 'mobile' : 'web' }) }));
it('unifies desktop sidebar order 首页 → 收集箱 → Agent and mobile bottom order 首页 → 收集箱 → Agent → 搜索', () => {
  const areaOrder = ['首页', '收集箱', 'Agent'];
  const { unmount } = render(<AreaNav active="knowledge" onNavigate={vi.fn()} />);
  expect(
    within(screen.getByRole('navigation', { name: '主导航' }))
      .getAllByRole('link')
      .map(x => x.textContent),
  ).toEqual(areaOrder);
  unmount();
  render(<MobileNav active="knowledge" onNavigate={vi.fn()} onSearch={vi.fn()} />);
  const mobileNav = screen.getByRole('navigation', { name: '主导航' });
  expect(
    within(mobileNav)
      .getAllByRole('link')
      .map(x => x.textContent),
  ).toEqual(areaOrder);
  expect(Array.from(mobileNav.querySelectorAll('a, button')).map(x => x.textContent?.trim())).toEqual([
    '首页',
    '收集箱',
    'Agent',
    '搜索',
  ]);
  const commands = shellCommands({
    settingsHref: '/settings',
    theme: 'system',
    changeTheme: vi.fn(),
    navigate: vi.fn(),
    openTrash: vi.fn(),
    openShortcuts: vi.fn(),
  });
  expect(commands.slice(0, 4).map(x => x.label)).toEqual(['首页', '收集箱', 'Agent', '博客管理']);
});
it('uses clean / href for 首页 on mobile navigation without forcing inbox redirect', () => {
  flags.mobile = true;
  try {
    render(<MobileNav active="captures" onNavigate={vi.fn()} onSearch={vi.fn()} />);
    expect(screen.getByRole('link', { name: '首页' })).toHaveAttribute('href', '/');
  } finally {
    flags.mobile = false;
  }
});
