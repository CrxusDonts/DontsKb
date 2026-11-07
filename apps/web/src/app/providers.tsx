import { createApiClient, createBackendClient } from '@dontskb/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createContext, type ReactNode, useContext, useState } from 'react';
import { authenticatedFetch } from '../features/auth/auth-client';
import { getPlatform } from '../platform/runtime';

const apiClient = createApiClient(getPlatform().apiOrigin, authenticatedFetch);
const backendClient = createBackendClient(getPlatform().apiOrigin, authenticatedFetch);
const BackendClientContext = createContext(backendClient);
const ApiClientContext = createContext(apiClient);

export function AppProviders({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());

  return (
    <ApiClientContext.Provider value={apiClient}>
      <BackendClientContext.Provider value={backendClient}>
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      </BackendClientContext.Provider>
    </ApiClientContext.Provider>
  );
}

export function useApiClient() {
  return useContext(ApiClientContext);
}

export function useBackendClient() {
  return useContext(BackendClientContext);
}
