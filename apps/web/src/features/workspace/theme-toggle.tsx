import { Button } from '@dontskb/ui/kit/button';
import { Monitor as MonitorIcon, Moon as MoonIcon, Sun as SunIcon } from 'lucide-react';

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
      className={menu ? 'min-h-8 w-full justify-start text-kb-fg' : 'size-8 px-0 pointer-coarse:min-w-11'}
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
