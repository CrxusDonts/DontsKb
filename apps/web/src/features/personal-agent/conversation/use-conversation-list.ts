import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '../../../app/query-keys';
import type { PersonalAgentApi } from '../personal-agent-api';

export function useConversationList(api: PersonalAgentApi, origin: string, owner: string | undefined, active = false) {
  return useQuery({
    queryKey: queryKeys.personalAgent.conversations(origin, owner),
    queryFn: ({ signal }) => api.list(signal),
    enabled: !!owner,
    staleTime: 15_000,
    refetchOnWindowFocus: true,
    refetchInterval: query =>
      active || query.state.data?.some(item => (item.attention?.length ?? 0) > 0) ? 15_000 : false,
    refetchIntervalInBackground: false,
  });
}
