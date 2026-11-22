import { Button } from '@dontskb/ui/kit/button';
import { Brain, Cpu, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { useBackendClient } from '../../../app/providers';
import { getPlatform } from '../../../platform/runtime';
import { SettingsListSkeleton } from '../../../ui/settings-list-skeleton';
import { useAccountId } from '../../auth/account-scope';
import { authenticatedFetch } from '../../auth/auth-client';
import { createPersonalAgentApi } from '../personal-agent-api';
import { createAgentSkillsApi } from '../skills/agent-skills-api';
import { AgentSkillsSettings } from '../skills/agent-skills-settings';
import { ExecutionSettingsPanel } from './execution-settings';
import { createExecutionSettingsApi } from './execution-settings-api';
import { MemorySettingsPanel } from './memory-settings';

export function PersonalAgentSettings({
  conversation,
  tab,
  close,
}: {
  conversation?: string | undefined;
  tab?: 'memory' | 'skills' | 'connections' | 'permissions' | undefined;
  close: () => void;
}) {
  const client = useBackendClient();
  const owner = useAccountId();
  const origin = getPlatform().apiOrigin;
  const api = useMemo(() => createPersonalAgentApi(client, authenticatedFetch, origin), [client, origin]);
  const executionApi = useMemo(() => createExecutionSettingsApi(client), [client]);
  const skillsApi = useMemo(() => createAgentSkillsApi(client, authenticatedFetch, origin), [client, origin]);
  const scope = JSON.stringify([origin, owner]);
  const memoryRef = useRef<HTMLDivElement>(null);
  const skills = useRef<HTMLDivElement>(null);
  const executionRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (tab === 'skills') skills.current?.scrollIntoView?.({ block: 'start' });
  }, [tab, owner]);
  if (!owner) {
    return (
      <div className="rounded-kb-card border border-kb-line">
        <SettingsListSkeleton label="正在读取账号…" rows={3} />
      </div>
    );
  }
  return (
    <>
      <nav aria-label="Agent 分区跳转" className="mb-5 flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-7 rounded-kb-menu-item border border-solid border-kb-line bg-kb-surface px-2.5 text-xs text-kb-fg-muted hover:border-kb-line-strong hover:bg-kb-sidebar hover:text-kb-fg"
          onClick={() => memoryRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })}
        >
          <Brain size={13} aria-hidden="true" />
          长期记忆
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-7 rounded-kb-menu-item border border-solid border-kb-line bg-kb-surface px-2.5 text-xs text-kb-fg-muted hover:border-kb-line-strong hover:bg-kb-sidebar hover:text-kb-fg"
          onClick={() => skills.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })}
        >
          <Sparkles size={13} aria-hidden="true" />
          技能
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-7 rounded-kb-menu-item border border-solid border-kb-line bg-kb-surface px-2.5 text-xs text-kb-fg-muted hover:border-kb-line-strong hover:bg-kb-sidebar hover:text-kb-fg"
          onClick={() => executionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })}
        >
          <Cpu size={13} aria-hidden="true" />
          执行限制
        </Button>
      </nav>
      <div ref={memoryRef}>
        <MemorySettingsPanel
          key={scope}
          api={api}
          scope={scope}
          conversation={conversation ?? null}
          close={close}
          presentation="page"
        />
      </div>
      <div ref={skills}>
        <AgentSkillsSettings key={`skills:${scope}`} api={skillsApi} scope={scope} />
      </div>
      <div ref={executionRef}>
        <ExecutionSettingsPanel key={`execution:${scope}`} api={executionApi} scope={scope} />
      </div>
    </>
  );
}
