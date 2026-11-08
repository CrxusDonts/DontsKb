import { useQuery } from '@tanstack/react-query';
import { getCurrentAccount } from './draft-account';

export function useAccountProfile() {
  return useQuery({
    queryKey: ['auth', 'me'],
    queryFn: ({ signal }) => getCurrentAccount(signal),
    staleTime: Infinity,
  });
}
