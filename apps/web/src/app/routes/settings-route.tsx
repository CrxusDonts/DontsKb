import { getRouteApi, useNavigate } from '@tanstack/react-router';
import { SettingsPage } from '../../features/settings/settings-page';
import {
  initialSettingsSection,
  parseSettingsSearch,
  settingsSectionSearch,
} from '../../features/settings/settings-search';

const settingsRoute = getRouteApi('/settings');

export function SettingsRoute() {
  const search = settingsRoute.useSearch();
  const navigate = useNavigate({ from: '/settings' });
  return (
    <SettingsPage
      initialSection={initialSettingsSection(search.section)}
      agentTab={search.tab}
      conversation={search.conversation}
      returnTo={search.returnTo}
      onSectionChange={section =>
        void navigate({
          search: parseSettingsSearch({ ...search, section: settingsSectionSearch(section), tab: undefined }),
        })
      }
      onAgentTabChange={tab =>
        void navigate({ search: { ...search, section: tab === 'memory' ? 'agent' : 'connections', tab } })
      }
    />
  );
}
