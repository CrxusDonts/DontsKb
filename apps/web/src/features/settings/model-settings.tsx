import { useMemo } from 'react';
import { useBackendClient } from '../../app/providers';
import { getPlatform } from '../../platform/runtime';
import { SettingsListSkeleton } from '../../ui/settings-list-skeleton';
import { useAccountId } from '../auth/account-scope';
import { authenticatedFetch } from '../auth/auth-client';
import { type AgentEmbeddingApi, createPersonalAgentApi } from '../personal-agent/personal-agent-api';
import { ModelProfilesPanel } from './model-profiles';
import { createModelProfilesApi } from './model-profiles-api';

export function ModelSettingsSection({
  personalAgentApi,
}: {
  personalAgentApi?: AgentEmbeddingApi | undefined;
} = {}) {
  const client = useBackendClient();
  const owner = useAccountId();
  const origin = getPlatform().apiOrigin;
  const api = useMemo(() => createModelProfilesApi(client), [client]);
  const fallbackEmbeddingApi = useMemo(
    () => createPersonalAgentApi(client, authenticatedFetch, origin),
    [client, origin],
  );
  const embeddingApi = personalAgentApi ?? fallbackEmbeddingApi;
  if (!owner) {
    return (
      <div className="kb-glass-panel rounded-kb-panel">
        <SettingsListSkeleton label="正在读取账号…" rows={3} />
      </div>
    );
  }
  return (
    <ModelProfilesPanel
      key={JSON.stringify([origin, owner])}
      scope={JSON.stringify([origin, owner])}
      api={api}
      embeddingApi={embeddingApi}
    />
  );
}
