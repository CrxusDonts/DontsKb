import { Button } from '@dontskb/ui/kit/button';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { useNavigate } from '@tanstack/react-router';
import { X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PersonalAgentSettings } from '../personal-agent/settings/agent-settings-page';
import { WorkspaceAppFrame } from '../workspace/workspace-app-frame';
import { ConnectionsSettings } from './connections-settings';
import { DataSettings } from './data-settings';
import { DeviceSessionsSection } from './device-sessions';
import { ModelSettingsSection } from './model-settings';
import { settingsCategories } from './settings-categories';
import { SettingsSectionHeader } from './settings-layout';
import { SettingsNavigation, type SettingsSection } from './settings-navigation';
import { SettingsPreferences } from './settings-preferences';
import type { AgentSettingsTab } from './settings-search';
import { ShortcutsSettings } from './shortcuts-settings';
import { TrashSettings } from './trash-settings';
export function SettingsPage({
  initialSection = '通用',
  agentTab,
  conversation,
  returnTo = '/',
  onSectionChange,
}: {
  initialSection?: SettingsSection;
  agentTab?: AgentSettingsTab | undefined;
  conversation?: string | undefined;
  returnTo?: string | undefined;
  onSectionChange?: ((section: SettingsSection) => void) | undefined;
} = {}) {
  const navigate = useNavigate();
  const available = (value: SettingsSection) =>
    settingsCategories.some(category => category.label === value) ? value : '通用';
  const [section, setSection] = useState<SettingsSection>(available(initialSection));
  useEffect(() => setSection(available(initialSection)), [initialSection]);
  const content = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (content.current) content.current.scrollTop = 0;
  }, [section]);
  const category = settingsCategories.find(category => category.label === section)!;
  return (
    <WorkspaceAppFrame active="settings" onNavigate={href => void navigate({ href })}>
      <section aria-label="设置" className="flex min-h-0 min-w-0 flex-1 flex-col bg-kb-paper font-kb-ui text-kb-fg">
        <header className="box-border flex h-[46px] shrink-0 items-center justify-between border-0 border-b border-solid border-kb-line bg-kb-paper px-5 max-[840px]:px-4">
          <div className="flex min-w-0 items-center gap-2">
            <span className="text-[13.5px] font-semibold text-kb-fg">设置</span>
            <span className="text-kb-fg-faint max-[840px]:hidden" aria-hidden="true">
              /
            </span>
            <span className="truncate text-[12.5px] font-normal text-kb-fg-muted max-[840px]:hidden" aria-hidden="true">
              {category.label}
            </span>
          </div>
          <TooltipProvider>
            <Tooltip content="返回">
              <Button
                asChild
                variant="ghost"
                size="sm"
                className="size-8 px-0 text-kb-fg-muted hover:text-kb-fg pointer-coarse:min-w-11"
              >
                <a
                  href={returnTo}
                  aria-label="返回"
                  onClick={event => {
                    if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
                      event.preventDefault();
                      void navigate({ href: returnTo });
                    }
                  }}
                >
                  <X size={16} aria-hidden="true" />
                </a>
              </Button>
            </Tooltip>
          </TooltipProvider>
        </header>
        <div className="flex min-h-0 min-w-0 flex-1 max-[840px]:flex-col" data-settings-section={section}>
          <SettingsNavigation
            value={section}
            onChange={name => {
              if (onSectionChange) onSectionChange(name);
              else setSection(name);
            }}
          />
          <section
            ref={content}
            className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-kb-paper px-8 py-6 max-[840px]:px-4 max-[840px]:py-4"
          >
            <div className="@container mx-auto w-full max-w-[720px]">
              <SettingsSectionHeader title={category.label} description={category.description} />
              {section === 'Agent' && (
                <PersonalAgentSettings
                  tab={agentTab}
                  conversation={conversation}
                  close={() => void navigate({ href: returnTo })}
                />
              )}
              {section === '连接与授权' && (
                <ConnectionsSettings
                  conversation={conversation}
                  focusPermissions={agentTab === 'permissions'}
                  close={() => void navigate({ href: returnTo })}
                />
              )}
              {section === '模型服务' && <ModelSettingsSection />}
              {section === '通用' && <SettingsPreferences />}
              {section === '数据管理' && <DataSettings />}
              {section === '回收站' && <TrashSettings />}
              {section === '快捷键' && <ShortcutsSettings />}
              {section === '设备与会话' && <DeviceSessionsSection />}
            </div>
          </section>
        </div>
      </section>
    </WorkspaceAppFrame>
  );
}
