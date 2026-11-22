import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { SettingsGroup, SettingsRow } from '../../../../src/features/settings/settings-layout';
import { SettingsNavigation } from '../../../../src/features/settings/settings-navigation';

afterEach(() => vi.unstubAllGlobals());

it('labels an expanded form control and exposes its group title, description, actions, and footer', () => {
  render(
    <SettingsGroup
      title="服务连接"
      description="配置外部连接"
      actions={<button type="button">刷新</button>}
      footer={<span>页脚提示</span>}
    >
      <SettingsRow label="名称" htmlFor="connection-name" description="用于识别连接">
        <input id="connection-name" />
      </SettingsRow>
    </SettingsGroup>,
  );
  expect(screen.getByRole('group', { name: '服务连接' })).toBeVisible();
  expect(screen.getByText('配置外部连接')).toBeVisible();
  expect(screen.getByRole('button', { name: '刷新' })).toBeVisible();
  expect(screen.getByText('页脚提示')).toBeVisible();
  expect(screen.getByRole('textbox', { name: '名称' })).toBeVisible();
  expect(screen.getByText('用于识别连接')).toBeVisible();
});

it('marks the desktop category as current and delegates navigation', () => {
  const change = vi.fn();
  render(<SettingsNavigation value="通用" onChange={change} />);
  expect(screen.getByRole('button', { name: '回收站' })).toBeVisible();
  expect(screen.getByRole('button', { name: '通用' })).toHaveAttribute('aria-current', 'page');
  fireEvent.click(screen.getByRole('button', { name: '设备与会话' }));
  expect(change).toHaveBeenCalledWith('设备与会话');
});

it('uses a kit select at 840px and keeps composing Escape and Enter from acting', async () => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  );
  const change = vi.fn();
  const user = userEvent.setup();
  render(<SettingsNavigation value="通用" onChange={change} />);
  const trigger = screen.getByRole('combobox', { name: '设置分类' });
  await user.click(trigger);
  const list = screen.getByRole('listbox');
  expect(screen.getByRole('option', { name: '回收站' })).toBeVisible();
  fireEvent.compositionStart(list);
  fireEvent.keyDown(list, { key: 'Escape', isComposing: true, keyCode: 229 });
  expect(screen.getByRole('listbox')).toBeVisible();
  fireEvent.keyDown(screen.getByRole('option', { name: '数据管理' }), { key: 'Enter', isComposing: true });
  expect(change).not.toHaveBeenCalled();
  fireEvent.compositionEnd(list);
  await user.click(screen.getByRole('option', { name: '数据管理' }));
  expect(change).toHaveBeenCalledWith('数据管理');
  expect(trigger).toHaveTextContent('通用');
});

it('does not open the compact category trigger on a composing Enter', () => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  );
  render(<SettingsNavigation value="通用" onChange={vi.fn()} />);
  const trigger = screen.getByRole('combobox', { name: '设置分类' });
  fireEvent.compositionStart(trigger);
  fireEvent.keyDown(trigger, { key: 'Enter', isComposing: true, keyCode: 229 });
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  fireEvent.compositionEnd(trigger);
  fireEvent.keyDown(trigger, { key: 'Enter', keyCode: 229 });
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  fireEvent.keyDown(trigger, { key: 'Enter' });
  expect(screen.getByRole('listbox')).toBeVisible();
});

it('groups desktop categories and filters them via keyword search without losing order', () => {
  render(<SettingsNavigation value="通用" onChange={vi.fn()} />);
  expect(screen.getByText('工作区')).toBeVisible();
  expect(screen.getByText('AI 与能力')).toBeVisible();
  expect(screen.getByText('数据与安全')).toBeVisible();

  const searchInput = screen.getByRole('searchbox', { name: '搜索设置' });
  fireEvent.change(searchInput, { target: { value: 'tavily' } });
  expect(screen.getByRole('button', { name: '连接与授权' })).toBeVisible();
  expect(screen.queryByRole('button', { name: '通用' })).not.toBeInTheDocument();

  fireEvent.change(searchInput, { target: { value: '不存在的设置词' } });
  expect(screen.getByText('未找到匹配的设置分类')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '显示全部分类' }));
  expect(screen.getByRole('button', { name: '通用' })).toBeVisible();
  expect(screen.getByRole('button', { name: '连接与授权' })).toBeVisible();
});
