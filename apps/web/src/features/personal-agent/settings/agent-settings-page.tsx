import { useEffect, useMemo, useRef } from 'react';
import { useBackendClient } from '../../../app/providers';
import { getPlatform } from '../../../platform/runtime';
import { useAccountId } from '../../auth/account-scope';
import { authenticatedFetch } from '../../auth/auth-client';
import { createCodeArtifactApi } from '../code/code-artifact-api';
import { CodeSkillsSettings } from '../code/code-skills-settings';
import { createPersonalAgentApi } from '../personal-agent-api';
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
  const codeApi = useMemo(() => createCodeArtifactApi(client), [client]);
  const scope = JSON.stringify([origin, owner]);
  const skills = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (tab === 'skills') skills.current?.scrollIntoView?.({ block: 'start' });
  }, [tab, owner]);
  if (!owner) return <p role="status">正在读取账号…</p>;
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
        <CodeSkillsSettings key={`skills:${scope}`} api={codeApi} scope={scope} />
      </div>
      <ExecutionSettingsPanel key={`execution:${scope}`} api={executionApi} scope={scope} />
    </>
  );
}
