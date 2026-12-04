import { render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AreaNav } from '../../../../src/features/shell/area-nav';
import { MobileNav } from '../../../../src/features/shell/mobile-nav';
import { shellCommands } from '../../../../src/features/shell/shell-commands';

const flags = vi.hoisted(() => ({ mobile: false }));
vi.mock('../../../../src/platform/runtime', () => ({ getPlatform: () => ({ kind: flags.mobile ? 'mobile' : 'web' }) }));
it('keeps desktop sidebar order 首页 → 收集箱 → Agent and mobile bottom order 收集箱 → Agent → 首页 → 搜索', () => {
  const desktopOrder = ['首页', '收集箱', 'Agent'];
  const mobileLinkOrder = ['收集箱', 'Agent', '首页'];
  const { unmount } = render(<AreaNav active="knowledge" onNavigate={vi.fn()} />);
  expect(
    within(screen.getByRole('navigation', { name: '主导航' }))
      .getAllByRole('link')
      .map(x => x.textContent),
  ).toEqual(desktopOrder);
  unmount();
  render(<MobileNav active="knowledge" onNavigate={vi.fn()} onSearch={vi.fn()} />);
  const mobileNav = screen.getByRole('navigation', { name: '主导航' });
  expect(
    within(mobileNav)
      .getAllByRole('link')
      .map(x => x.textContent),
  ).toEqual(mobileLinkOrder);
  expect(Array.from(mobileNav.children).map(x => x.textContent?.trim())).toEqual(['收集箱', 'Agent', '首页', '搜索']);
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
it('opens knowledge explicitly via /?home=knowledge on mobile navigation without changing inbox landing', () => {
  flags.mobile = true;
  try {
    render(<MobileNav active="captures" onNavigate={vi.fn()} onSearch={vi.fn()} />);
    expect(screen.getByRole('link', { name: '首页' })).toHaveAttribute('href', '/?home=knowledge');
  } finally {
    flags.mobile = false;
  }
});
