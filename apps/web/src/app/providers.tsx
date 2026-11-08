import { createBackendClient } from '@dontskb/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createContext, type ReactNode, useContext, useState } from 'react';
import { authenticatedFetch } from '../features/auth/auth-client';
import { getPlatform } from '../platform/runtime';

const backendClient = createBackendClient(getPlatform().apiOrigin, authenticatedFetch);
const BackendClientContext = createContext(backendClient);

export function AppProviders({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());

  return (
    <BackendClientContext.Provider value={backendClient}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </BackendClientContext.Provider>
  );
}

export function useBackendClient() {
  return useContext(BackendClientContext);
}
