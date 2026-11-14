import { useMemo } from 'react';
import { useBackendClient } from '../../../app/providers';
import { getPlatform } from '../../../platform/runtime';
import { useAccountId } from '../../auth/account-scope';
import { authenticatedFetch } from '../../auth/auth-client';
import { createCodeArtifactApi } from '../code/code-artifact-api';
import { CodeSkillsSettings } from '../code/code-skills-settings';
import { MemorySettingsPanel } from './memory-settings';
import { createPersonalAgentApi } from '../personal-agent-api';

export function PersonalAgentSettings({
  conversation,
  close,
}: {
  conversation?: string | undefined;
  close: () => void;
}) {
  const client = useBackendClient();
  const owner = useAccountId();
  const origin = getPlatform().apiOrigin;
  const api = useMemo(() => createPersonalAgentApi(client, authenticatedFetch, origin), [client, origin]);
  const codeApi = useMemo(() => createCodeArtifactApi(client), [client]);
  const scope = JSON.stringify([origin, owner]);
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
      <CodeSkillsSettings key={`skills:${scope}`} api={codeApi} scope={scope} />
    </>
  );
}
