import type { ThemePreference } from '../../app/theme';
import type { PaletteCommand } from './command-palette';
import { workspaceAreas } from './workspace-areas';

export function shellCommands(options: {
  settingsHref: string;
  theme: ThemePreference;
  changeTheme: (theme: ThemePreference) => void;
  navigate: (href: string) => void;
  openTrash: () => void;
  openShortcuts: () => void;
}): PaletteCommand[] {
  return [
    ...workspaceAreas().map(item => ({
      id: item.area,
      label: item.label,
      group: '前往' as const,
      run: () => options.navigate(item.href),
    })),
    { id: 'blog', label: '博客管理', group: '前往', run: () => options.navigate('/publishing') },
    { id: 'settings', label: '设置', group: '前往', run: () => options.navigate(options.settingsHref) },
    { id: 'trash', label: '回收站', group: '前往', run: options.openTrash },
    ...(
      [
        { value: 'light', label: '浅色' },
        { value: 'dark', label: '暗色' },
        { value: 'system', label: '跟随系统' },
      ] as const
    ).map(item => ({
      id: `theme:${item.value}`,
      label: item.label,
      group: '外观' as const,
      checked: options.theme === item.value,
      run: () => options.changeTheme(item.value),
    })),
    { id: 'shortcuts', label: '键盘快捷键', group: '帮助', shortcut: '⌘/', run: options.openShortcuts },
  ];
}
