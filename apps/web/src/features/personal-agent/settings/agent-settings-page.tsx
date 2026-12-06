import { Tabs, TabsContent, TabsList, TabsTrigger } from '@dontskb/ui/kit/tabs';
import { Brain, ShieldCheck, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useBackendClient } from '../../../app/providers';
import { getPlatform } from '../../../platform/runtime';
import { SettingsListSkeleton } from '../../../ui/settings-list-skeleton';
import { useAccountId } from '../../auth/account-scope';
import { authenticatedFetch } from '../../auth/auth-client';
import type { SettingsSlug } from '../../settings/settings-categories';
import { createPersonalAgentApi } from '../personal-agent-api';
import { createAgentSkillsApi } from '../skills/agent-skills-api';
import { AgentSkillsSettings } from '../skills/agent-skills-settings';
import { ApprovalSettingsPanel } from './approval-settings';
import { ExecutionSettingsPanel } from './execution-settings';
import { createExecutionSettingsApi } from './execution-settings-api';
import { MemorySettingsPanel } from './memory-settings';

export type PersonalAgentSettingsTab = 'memory' | 'skills' | 'execution';

export function PersonalAgentSettings({
  tab,
  isActive = true,
  onNavigateCategory,
}: {
  tab?: PersonalAgentSettingsTab | undefined;
  isActive?: boolean | undefined;
  onNavigateCategory?: ((slug: SettingsSlug) => void) | undefined;
}) {
  const client = useBackendClient();
  const owner = useAccountId();
  const origin = getPlatform().apiOrigin;
  const api = useMemo(() => createPersonalAgentApi(client, authenticatedFetch, origin), [client, origin]);
  const executionApi = useMemo(() => createExecutionSettingsApi(client), [client]);
  const skillsApi = useMemo(() => createAgentSkillsApi(client, authenticatedFetch, origin), [client, origin]);
  const scope = JSON.stringify([origin, owner]);
  const [activeTab, setActiveTab] = useState<PersonalAgentSettingsTab>(tab ?? 'memory');

  useEffect(() => {
    if (tab) setActiveTab(tab);
  }, [tab]);

  if (!owner) {
    return (
      <div className="kb-glass-panel rounded-kb-panel">
        <SettingsListSkeleton label="正在读取账号…" rows={3} />
      </div>
    );
  }

  return (
    <Tabs
      value={activeTab}
      onValueChange={value => setActiveTab(value as PersonalAgentSettingsTab)}
      className="gap-4"
    >
      <TabsList
        variant="underline"
        aria-label="Agent 设置分区"
        className="w-full flex-nowrap justify-start gap-1 overflow-x-auto"
      >
        <TabsTrigger value="memory" className="px-3.5 py-2">
          <Brain size={14} aria-hidden="true" />
          长期记忆
        </TabsTrigger>
        <TabsTrigger value="skills" className="px-3.5 py-2">
          <Sparkles size={14} aria-hidden="true" />
          技能
        </TabsTrigger>
        <TabsTrigger value="execution" className="px-3.5 py-2">
          <ShieldCheck size={14} aria-hidden="true" />
          执行与安全
        </TabsTrigger>
      </TabsList>
      <TabsContent value="memory">
        {activeTab === 'memory' && (
          <MemorySettingsPanel
            key={scope}
            api={api}
            scope={scope}
            isActive={isActive}
            onOpenModelSettings={onNavigateCategory ? () => onNavigateCategory('models') : undefined}
          />
        )}
      </TabsContent>
      <TabsContent value="skills">
        {activeTab === 'skills' && <AgentSkillsSettings key={`skills:${scope}`} api={skillsApi} scope={scope} />}
      </TabsContent>
      <TabsContent value="execution">
        {activeTab === 'execution' && (
          <>
            <ApprovalSettingsPanel key={`approval:${scope}`} api={api} scope={scope} />
            <ExecutionSettingsPanel key={`execution:${scope}`} api={executionApi} scope={scope} />
          </>
        )}
      </TabsContent>
    </Tabs>
  );
}
