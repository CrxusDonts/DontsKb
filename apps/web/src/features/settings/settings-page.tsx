import { Button } from '@dontskb/ui/kit/button';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { useNavigate } from '@tanstack/react-router';
import { X } from 'lucide-react';
import { useEffect, useLayoutEffect, useState } from 'react';
import { useContentArrival } from '../../ui/use-content-arrival';
import { PersonalAgentSettings } from '../personal-agent/settings/agent-settings-page';
import { useShellSidebarButton } from '../shell/app-shell';
import { TrashBrowser } from '../trash/trash-browser';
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
function SettingsContent({
  category,
  section,
  agentTab,
  conversation,
  returnTo,
  onSelectSection,
}: {
  category: (typeof settingsCategories)[number];
  section: SettingsSection;
  agentTab?: AgentSettingsTab | undefined;
  conversation?: string | undefined;
  returnTo: string;
  onSelectSection: (name: SettingsSection) => void;
}) {
  const navigate = useNavigate();
  const sidebarButton = useShellSidebarButton();
  const content = useContentArrival<HTMLElement>(section);
  useLayoutEffect(() => {
    if (content.current) content.current.scrollTop = 0;
  }, [section]);
  return (
    <section aria-label="设置" className="flex min-h-0 min-w-0 flex-1 flex-col bg-kb-paper font-kb-ui text-kb-fg">
      <header className="box-border flex h-[46px] shrink-0 items-center justify-between gap-2 border-0 border-b border-solid border-kb-line/70 bg-kb-paper px-5 max-md:px-2.5">
        <div className="flex min-w-0 items-center gap-2">
          {sidebarButton && <div className="shrink-0">{sidebarButton}</div>}
          <span className="text-[13.5px] font-semibold text-kb-fg">设置</span>
          <span className="text-kb-fg-faint max-md:hidden" aria-hidden="true">
            /
          </span>
          <span className="truncate text-[12.5px] font-normal text-kb-fg-muted max-md:hidden" aria-hidden="true">
            {category.label}
          </span>
        </div>
        <TooltipProvider>
          <Tooltip content="返回">
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="size-8 px-0 text-kb-fg-muted hover:text-kb-fg"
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
      <div className="flex min-h-0 min-w-0 flex-1 max-md:flex-col" data-settings-section={section}>
        <SettingsNavigation value={section} onChange={onSelectSection} />
        <section
          ref={content}
          className="relative min-h-0 min-w-0 flex-1 overflow-y-auto bg-kb-paper px-8 py-6 max-md:px-4 max-md:py-4"
        >
          <div className="@container mx-auto w-full max-w-[720px]">
            <SettingsSectionHeader title={category.label} description={category.description} />
            {section === 'Agent' && (
              <PersonalAgentSettings tab={agentTab === 'memory' || agentTab === 'skills' ? agentTab : undefined} />
            )}
            {section === '连接与授权' && (
              <ConnectionsSettings conversation={conversation} focusPermissions={agentTab === 'permissions'} />
            )}
            {section === '模型服务' && <ModelSettingsSection />}
            {section === '通用' && <SettingsPreferences />}
            {section === '数据管理' && <DataSettings />}
            {section === '回收站' && <TrashBrowser />}
            {section === '快捷键' && <ShortcutsSettings />}
            {section === '设备与会话' && <DeviceSessionsSection />}
          </div>
        </section>
      </div>
    </section>
  );
}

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
  const available = (value: SettingsSection) =>
    settingsCategories.some(category => category.label === value) ? value : '通用';
  const [section, setSection] = useState<SettingsSection>(available(initialSection));
  useEffect(() => setSection(available(initialSection)), [initialSection]);
  const category = settingsCategories.find(category => category.label === section)!;
  return (
    <WorkspaceAppFrame active="settings">
      <SettingsContent
        category={category}
        section={section}
        agentTab={agentTab}
        conversation={conversation}
        returnTo={returnTo}
        onSelectSection={name => {
          if (onSectionChange) onSectionChange(name);
          else setSection(name);
        }}
      />
    </WorkspaceAppFrame>
  );
}
