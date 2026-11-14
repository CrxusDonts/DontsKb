import { Button } from '@dontskb/ui/kit/button';
import { useNavigate } from '@tanstack/react-router';
import { X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { personalAgentEnabled } from '../../app/capabilities';
import { BlogSettings } from '../blog/blog-settings';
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
  onAgentTabChange?: ((tab: AgentSettingsTab) => void) | undefined;
} = {}) {
  const navigate = useNavigate();
  const available = (value: SettingsSection) =>
    settingsCategories.find(category => category.label === value)?.visible() ? value : '通用';
  const [section, setSection] = useState<SettingsSection>(available(initialSection));
  useEffect(() => setSection(available(initialSection)), [initialSection]);
  const content = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (content.current) content.current.scrollTop = 0;
  }, [section]);
  const [blogVisited, setBlogVisited] = useState(initialSection === '博客');
  useEffect(() => {
    if (section === '博客') setBlogVisited(true);
  }, [section]);
  const category = settingsCategories.find(category => category.label === section)!;
  return (
    <WorkspaceAppFrame active="settings" onNavigate={href => void navigate({ href })}>
      <section aria-label="设置" className="flex min-h-0 min-w-0 flex-1 flex-col bg-kb-surface font-kb-ui text-kb-fg">
        <header className="box-border flex h-[46px] shrink-0 items-center justify-between border-0 border-b border-solid border-kb-line px-4">
          <span className="font-semibold">设置</span>
          <Button asChild variant="ghost" size="sm" className="text-kb-fg-muted">
            <a
              href={returnTo}
              onClick={event => {
                if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
                  event.preventDefault();
                  void navigate({ href: returnTo });
                }
              }}
            >
              <X size={16} aria-hidden="true" />
              返回
            </a>
          </Button>
        </header>
        <div className="flex min-h-0 min-w-0 flex-1 max-[840px]:flex-col" data-settings-section={section}>
          <SettingsNavigation
            value={section}
            onChange={name => {
              if (onSectionChange) onSectionChange(name);
              else setSection(name);
            }}
          />
          <section ref={content} className="min-h-0 min-w-0 flex-1 overflow-y-auto px-8 py-5.5 max-[840px]:px-5">
            <div className="max-w-[640px]">
              <SettingsSectionHeader title={category.label} description={category.description} />
              {section === 'Agent' && personalAgentEnabled() && (
                <PersonalAgentSettings conversation={conversation} close={() => void navigate({ href: returnTo })} />
              )}
              {section === '连接与授权' && personalAgentEnabled() && (
                <ConnectionsSettings
                  conversation={conversation}
                  focusPermissions={agentTab === 'permissions'}
                  close={() => void navigate({ href: returnTo })}
                />
              )}
              {section === '模型服务' && personalAgentEnabled() && <ModelSettingsSection />}
              {section === '通用' && <SettingsPreferences />}
              {section === '数据管理' && <DataSettings />}
              {section === '回收站' && <TrashSettings />}
              {section === '快捷键' && <ShortcutsSettings />}
              {section === '设备与会话' && <DeviceSessionsSection />}
              {blogVisited && (
                <div hidden={section !== '博客'}>
                  <BlogSettings />
                </div>
              )}
            </div>
          </section>
        </div>
      </section>
    </WorkspaceAppFrame>
  );
}
