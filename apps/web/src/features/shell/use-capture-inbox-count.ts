import { useQuery } from '@tanstack/react-query';
import type { CaptureApi } from '../captures/capture-api';

export function useCaptureInboxCount(api: CaptureApi | undefined): number | undefined {
  const query = useQuery({
    queryKey: ['shell', 'capture-inbox-count'],
    queryFn: ({ signal }) => api!.list({ unorganized: true, limit: 1 }, signal),
    enabled: api !== undefined,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });
  return api === undefined || query.isPending || query.isError ? undefined : query.data?.total;
}
