import { useMemo } from 'react';
import { useBackendClient } from '../../app/providers';
import { getPlatform } from '../../platform/runtime';
import { useAccountId } from '../auth/account-scope';
import { SettingsListSkeleton } from '../personal-agent/settings/settings-list-skeleton';
import { ModelProfilesPanel } from './model-profiles';
import { createModelProfilesApi } from './model-profiles-api';

export function ModelSettingsSection() {
  const client = useBackendClient();
  const owner = useAccountId();
  const origin = getPlatform().apiOrigin;
  const api = useMemo(() => createModelProfilesApi(client), [client]);
  if (!owner) {
    return (
      <div className="rounded-kb-card border border-kb-line">
        <SettingsListSkeleton label="正在读取账号…" rows={3} />
      </div>
    );
  }
  return <ModelProfilesPanel key={JSON.stringify([origin, owner])} scope={JSON.stringify([origin, owner])} api={api} />;
}
