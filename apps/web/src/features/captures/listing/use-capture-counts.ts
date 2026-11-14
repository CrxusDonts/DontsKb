import { useQuery } from '@tanstack/react-query';
import { captureCreatedEvent, type CaptureApi } from '../capture-api';
import { useCaptureCountEvents } from '../capture-count-events';
import type { CaptureState } from './capture-filter-model';

export function useCaptureCounts(api: CaptureApi): {
  pending?: number | undefined;
  organized?: number | undefined;
  archived?: number | undefined;
} {
  useCaptureCountEvents(captureCreatedEvent);
  const options = (state: CaptureState) => ({
    queryKey: ['captures', 'count', state],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      api.list({ organizationState: state, trashed: false, limit: 1 }, signal),
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });
  const pending = useQuery(options('pending'));
  const organized = useQuery(options('organized'));
  const archived = useQuery(options('archived'));
  return {
    pending: pending.isError ? undefined : pending.data?.total,
    organized: organized.isError ? undefined : organized.data?.total,
    archived: archived.isError ? undefined : archived.data?.total,
  };
}
