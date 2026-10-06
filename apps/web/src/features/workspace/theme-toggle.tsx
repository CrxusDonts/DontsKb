import { Button } from '../../ui/button';
import { MonitorIcon, MoonIcon, SunIcon } from '@phosphor-icons/react';

import { type ThemePreference, useThemePreference } from '../../app/theme';

const themeOrder: readonly ThemePreference[] = ['light', 'dark', 'system'];

const themeDetails: Record<ThemePreference, { label: string; title: string; Icon: typeof SunIcon }> = {
  light: { label: '浅色', title: '主题：浅色（点击切换为深色）', Icon: SunIcon },
  dark: { label: '深色', title: '主题：深色（点击切换为跟随系统）', Icon: MoonIcon },
  system: { label: '跟随系统', title: '主题：跟随系统（点击切换为浅色）', Icon: MonitorIcon },
};

export function ThemeToggle({ menu = false }: { menu?: boolean }) {
  const [preference, setPreference] = useThemePreference();
  const { label, title, Icon } = themeDetails[preference];

  const cycleTheme = () => {
    const next = themeOrder[(themeOrder.indexOf(preference) + 1) % themeOrder.length] ?? 'system';
    setPreference(next);
  };

  return (
    <Button
      variant="ghost"
      size="sm"
      className={menu ? 'save-status-trigger account-tool-button theme-toggle' : 'icon-button theme-toggle'}
      type="button"
      aria-label={`切换主题（当前：${label}）`}
      title={title}
      onClick={cycleTheme}
    >
      <Icon size={19} aria-hidden="true" />
      {menu ? <span>主题：{label}</span> : null}
    </Button>
  );
}
