import {
  CaretDownIcon,
  GlobeIcon,
  KeyIcon,
  MonitorIcon,
  SparkleIcon,
  TerminalWindowIcon,
  UploadSimpleIcon,
} from '@phosphor-icons/react';
import { useRef, useState } from 'react';
import { personalAgentEnabled } from '../../app/capabilities';
import { Button } from '../../ui/button';

export const settingsSections = ['通用', 'Agent', '数据管理', '连接与授权', '博客'] as const;
export type SettingsSection = (typeof settingsSections)[number];
const icons = {
  '通用': MonitorIcon,
  'Agent': SparkleIcon,
  '数据管理': UploadSimpleIcon,
  '连接与授权': TerminalWindowIcon,
  '博客': GlobeIcon,
};

export function SettingsNavigation({
  value,
  onChange,
}: {
  value: SettingsSection;
  onChange: (value: SettingsSection) => void;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const CurrentIcon = icons[value];
  return (
    <aside className="settings-sidebar">
      <p className="settings-sidebar-title">设置</p>
      <Button
        ref={trigger}
        variant="ghost"
        className="settings-category-trigger"
        aria-expanded={open}
        aria-controls="settings-navigation"
        onClick={() => setOpen(!open)}
      >
        <CurrentIcon size={18} aria-hidden="true" />
        <span>设置分类：{value}</span>
        <CaretDownIcon size={16} aria-hidden="true" />
      </Button>
      <nav
        id="settings-navigation"
        className="settings-navigation"
        aria-label="设置分类"
        data-open={open}
        onKeyDown={event => {
          if (event.key === 'Escape' && open) {
            event.preventDefault();
            setOpen(false);
            trigger.current?.focus();
          }
        }}
      >
        {settingsSections
          .filter(name => name !== 'Agent' || personalAgentEnabled())
          .map(name => {
            const Icon = icons[name];
            return (
              <Button
                key={name}
                variant="ghost"
                className="settings-navigation-item"
                aria-current={value === name ? 'page' : undefined}
                onClick={() => {
                  onChange(name);
                  setOpen(false);
                  if (trigger.current?.getClientRects().length) trigger.current.focus();
                }}
              >
                <Icon size={18} aria-hidden="true" />
                <span>{name}</span>
              </Button>
            );
          })}
      </nav>
      <p className="settings-navigation-note">
        <KeyIcon size={15} aria-hidden="true" /> 你的私有工作区
      </p>
    </aside>
  );
}
