import type { ThemePreference } from '../../app/theme';
import type { PaletteCommand } from './command-palette';

export function shellCommands(options: {
  agentEnabled: boolean;
  settingsHref: string;
  theme: ThemePreference;
  changeTheme: (theme: ThemePreference) => void;
  navigate: (href: string) => void;
  openTrash: () => void;
  openShortcuts: () => void;
}): PaletteCommand[] {
  return [
    ...[
      { id: 'home', label: '首页', href: '/' },
      { id: 'captures', label: '收集箱', href: '/captures' },
      ...(options.agentEnabled ? [{ id: 'agent', label: 'Agent', href: '/agent' }] : []),
      { id: 'settings', label: '设置', href: options.settingsHref },
    ].map(item => ({ id: item.id, label: item.label, group: '前往' as const, run: () => options.navigate(item.href) })),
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
