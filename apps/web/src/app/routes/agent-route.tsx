import { getRouteApi } from '@tanstack/react-router';
import PersonalAgentPage from '../../features/personal-agent/agent-page';

const personalAgentRoute = getRouteApi('/_workspace/agent');

export function AgentRoute() {
  return <PersonalAgentPage {...personalAgentRoute.useSearch()} />;
}
