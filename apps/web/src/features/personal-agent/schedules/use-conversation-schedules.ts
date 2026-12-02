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
    await Promise.all([
      cache.invalidateQueries({ queryKey: key, exact: true }),
      cache.invalidateQueries({ queryKey: queryKeys.personalAgent.scheduleDirectory(origin, owner) }),
    ]);
  }, [cache, key, origin, owner]);
  const change = useScheduleChange(api, origin, owner);
  const changeSchedule = useCallback(
    (scheduleId: string, body: ScheduleChange) => change(id, scheduleId, body),
    [id, change],
  );
  return { scheduleQuery, schedulesByTask, refreshSchedules, changeSchedule };
}

export function useScheduleChange(api: PersonalAgentApi, origin: string, owner: string | undefined) {
  const cache = useQueryClient();
  return useCallback(
    async (conversationId: string | null, scheduleId: string, body: ScheduleChange) => {
      if (!conversationId || !owner) throw Error('请重新打开会话。');
      const key = queryKeys.personalAgent.schedules(origin, owner, conversationId);
      try {
        const saved = await api.changeSchedule(conversationId, scheduleId, body);
        cache.setQueryData<Schedule[]>(key, previous =>
          previous?.map(row => (row.id === saved.id && row.version <= saved.version ? saved : row)),
        );
      } catch (error) {
        await cache.cancelQueries({ queryKey: key, exact: true }, { revert: false });
        await cache.invalidateQueries({ queryKey: key, exact: true });
        throw error;
      } finally {
        const directory = queryKeys.personalAgent.scheduleDirectory(origin, owner);
        await cache.cancelQueries({ queryKey: directory }, { revert: false });
        await cache.invalidateQueries({ queryKey: directory });
      }
    },
    [api, cache, origin, owner],
  );
}
