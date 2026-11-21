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
  const skills = useRef<HTMLDivElement>(null);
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
      <MemorySettingsPanel
        key={scope}
        api={api}
        scope={scope}
        conversation={conversation ?? null}
        close={close}
        presentation="page"
      />
      <div ref={skills}>
        <AgentSkillsSettings key={`skills:${scope}`} api={skillsApi} scope={scope} />
      </div>
      <ExecutionSettingsPanel key={`execution:${scope}`} api={executionApi} scope={scope} />
    </>
  );
}
