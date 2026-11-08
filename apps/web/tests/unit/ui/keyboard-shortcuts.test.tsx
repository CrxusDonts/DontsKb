import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { KeyboardShortcutsContent } from '../../../src/ui/keyboard-shortcuts';

it('groups real shortcuts in settings', () => {
  render(<KeyboardShortcutsContent />);
  for (const name of ['写作', '块操作', '导航']) {
    expect(screen.getByRole('heading', { name })).toBeVisible();
  }
  for (const action of ['命令面板', '详情', '折叠侧栏', '快捷键', '查找替换', '选中文字出现格式工具条', '行首 / 插入'])
    expect(screen.getByText(action, { selector: 'dt' })).toBeVisible();
  expect(screen.getByText('向上 / 向下移动块')).toBeVisible();
  expect(screen.getByText('切换页面树、正文与打开的辅助面板').parentElement).toHaveTextContent('F6');
});
