import { createApiClient } from '@dontskb/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createContext, type ReactNode, useContext, useState } from 'react';
import { authenticatedFetch } from '../features/auth/auth-client';
import { getPlatform } from '../platform/runtime';

const apiClient = createApiClient(getPlatform().apiOrigin, authenticatedFetch);
const ApiClientContext = createContext(apiClient);

export function AppProviders({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());

  return (
    <ApiClientContext.Provider value={apiClient}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </ApiClientContext.Provider>
  );
}

export function useApiClient() {
  return useContext(ApiClientContext);
}
