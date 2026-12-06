import { Button } from '@dontskb/ui/kit/button';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { useNavigate } from '@tanstack/react-router';
import { X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { getPlatform } from '../../platform/runtime';
import { useContentArrival } from '../../ui/use-content-arrival';
import { authenticatedFetch } from '../auth/auth-client';
import { createPersonalAgentApi } from '../personal-agent/personal-agent-api';
import { PersonalAgentSettings } from '../personal-agent/settings/agent-settings-page';
import { useShellSidebarButton } from '../shell/app-shell';
import { TrashBrowser } from '../trash/trash-browser';
import { WorkspaceAppFrame } from '../workspace/workspace-app-frame';
import { ConnectionsSettings } from './connections-settings';
import { DataSettings } from './data-settings';
import { DeviceSessionsSection } from './device-sessions';
import { ModelSettingsSection } from './model-settings';
import { type SettingsSlug, settingsCategories } from './settings-categories';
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
  const client = useBackendClient();
  const origin = getPlatform().apiOrigin;
  const personalAgentApi = useMemo(() => createPersonalAgentApi(client, authenticatedFetch, origin), [client, origin]);
  const sidebarButton = useShellSidebarButton();
  const content = useContentArrival<HTMLElement>(section);
  const handleNavigateCategory = useCallback(
    (slug: SettingsSlug) => {
      const target = settingsCategories.find(item => item.slug === slug);
      if (target) onSelectSection(target.label);
    },
    [onSelectSection],
  );
  const [visitedSections, setVisitedSections] = useState<ReadonlySet<SettingsSection>>(() => new Set([section]));
  useEffect(() => {
    setVisitedSections(prev => (prev.has(section) ? prev : new Set([...prev, section])));
  }, [section]);
  const hasVisited = (name: SettingsSection) => name === section || visitedSections.has(name);
  useLayoutEffect(() => {
    if (content.current) content.current.scrollTop = 0;
  }, [section]);
  return (
    <section aria-label="设置" className="flex min-h-0 min-w-0 flex-1 flex-col bg-transparent font-kb-ui text-kb-ink">
      <header className="box-border flex h-[52px] shrink-0 items-center justify-between gap-2 bg-transparent px-5 max-md:px-3">
        <div className="flex min-w-0 items-center gap-2">
          {sidebarButton && <div className="shrink-0">{sidebarButton}</div>}
          <span className="text-[13.5px] font-semibold text-kb-ink">设置</span>
          <span className="text-kb-ink-3 max-md:hidden" aria-hidden="true">
            /
          </span>
          <span className="truncate text-[12.5px] font-normal text-kb-ink-2 max-md:hidden" aria-hidden="true">
            {category.label}
          </span>
        </div>
        <TooltipProvider>
          <Tooltip content="返回">
            <Button
              asChild
              variant="glass"
              size="sm"
              className="size-9 rounded-full px-0 text-kb-ink-2 hover:text-kb-ink"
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
          className="relative min-h-0 min-w-0 flex-1 overflow-y-auto bg-transparent px-8 pt-2 pb-10 max-md:px-4 max-md:pt-2 max-md:pb-24"
        >
          <div className="@container mx-auto w-full max-w-[720px]">
            <SettingsSectionHeader title={category.label} description={category.description} />
            {hasVisited('Agent') && (
              <div
                hidden={section !== 'Agent'}
                aria-hidden={section !== 'Agent' || undefined}
                inert={section !== 'Agent'}
              >
                <PersonalAgentSettings
                  tab={agentTab === 'memory' || agentTab === 'skills' ? agentTab : undefined}
                  isActive={section === 'Agent'}
                  onNavigateCategory={handleNavigateCategory}
                />
              </div>
            )}
            {hasVisited('连接与授权') && (
              <div
                hidden={section !== '连接与授权'}
                aria-hidden={section !== '连接与授权' || undefined}
                inert={section !== '连接与授权'}
              >
                <ConnectionsSettings conversation={conversation} focusPermissions={agentTab === 'permissions'} />
              </div>
            )}
            {hasVisited('模型服务') && (
              <div
                hidden={section !== '模型服务'}
                aria-hidden={section !== '模型服务' || undefined}
                inert={section !== '模型服务'}
              >
                <ModelSettingsSection personalAgentApi={personalAgentApi} />
              </div>
            )}
            {hasVisited('通用') && (
              <div hidden={section !== '通用'} aria-hidden={section !== '通用' || undefined} inert={section !== '通用'}>
                <SettingsPreferences />
              </div>
            )}
            {hasVisited('数据管理') && (
              <div
                hidden={section !== '数据管理'}
                aria-hidden={section !== '数据管理' || undefined}
                inert={section !== '数据管理'}
              >
                <DataSettings />
              </div>
            )}
            {hasVisited('回收站') && (
              <div
                hidden={section !== '回收站'}
                aria-hidden={section !== '回收站' || undefined}
                inert={section !== '回收站'}
              >
                <TrashBrowser />
              </div>
            )}
            {hasVisited('快捷键') && (
              <div
                hidden={section !== '快捷键'}
                aria-hidden={section !== '快捷键' || undefined}
                inert={section !== '快捷键'}
              >
                <ShortcutsSettings />
              </div>
            )}
            {hasVisited('设备与会话') && (
              <div
                hidden={section !== '设备与会话'}
                aria-hidden={section !== '设备与会话' || undefined}
                inert={section !== '设备与会话'}
              >
                <DeviceSessionsSection />
              </div>
            )}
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
