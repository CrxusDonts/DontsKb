import type { BackendComponents } from '@dontskb/api-client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { queryKeys } from '../../../app/query-keys';
import type { PersonalAgentApi } from '../personal-agent-api';

export type Schedule = BackendComponents['schemas']['AgentSchedule'];
export type ScheduleChange = BackendComponents['schemas']['AgentScheduleChange'];

export function useConversationSchedules(
  api: PersonalAgentApi,
  origin: string,
  owner: string | undefined,
  id: string | null,
  snapshotReady: boolean,
) {
  const cache = useQueryClient();
  const key = useMemo(() => queryKeys.personalAgent.schedules(origin, owner, id), [origin, owner, id]);
  const scheduleQuery = useQuery({
    queryKey: key,
    enabled: !!owner && !!id && snapshotReady,
    staleTime: 0,
    refetchOnWindowFocus: true,
    queryFn: async ({ signal }) => {
      const fresh = await api.listSchedules(id!, signal);
      const known = new Map(cache.getQueryData<Schedule[]>(key)?.map(row => [row.id, row]));
      return fresh.map(row => {
        const previous = known.get(row.id);
        return previous && previous.version > row.version ? previous : row;
      });
    },
  });
  const schedulesByTask = useMemo(() => {
    const grouped = new Map<string, Schedule[]>();
    for (const schedule of scheduleQuery.data ?? []) {
      const group = grouped.get(schedule.createdByTaskId);
      if (group) group.push(schedule);
      else grouped.set(schedule.createdByTaskId, [schedule]);
    }
    return grouped;
  }, [scheduleQuery.data]);
  const refreshSchedules = useCallback(async () => {
    // Cancel even an initial read which might have started before the tool committed.
    await cache.cancelQueries({ queryKey: key, exact: true }, { revert: false });
    await cache.invalidateQueries({ queryKey: key, exact: true });
  }, [cache, key]);
  const changeSchedule = useCallback(
    async (scheduleId: string, body: ScheduleChange) => {
      if (!id || !owner) throw Error('请重新打开会话。');
      try {
        const saved = await api.changeSchedule(id, scheduleId, body);
        cache.setQueryData<Schedule[]>(key, previous =>
          previous?.map(row => (row.id === saved.id && row.version <= saved.version ? saved : row)),
        );
      } catch (error) {
        await refreshSchedules();
        throw error;
      }
    },
    [api, cache, key, id, owner, refreshSchedules],
  );
  return { scheduleQuery, schedulesByTask, refreshSchedules, changeSchedule };
}
