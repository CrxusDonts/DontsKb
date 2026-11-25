import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { createRoot } from 'react-dom/client';
import { ModelProfilesPanel } from '../../../src/features/settings/model-profiles';
import type { ModelCatalog, ModelProfile, ModelProfilesApi } from '../../../src/features/settings/model-profiles-api';
import '../../../src/styles/tailwind.css';
import '../../../src/styles/base.css';

const profile: ModelProfile = {
  id: 'a',
  revision: 1,
  configurationVersionId: 'v1',
  name: '模型 A',
  providerId: 'p',
  modelName: 'model-a',
  enabled: true,
  archived: false,
  reasoningSummary: false,
  options: { maxOutputTokens: 16384, requestTimeoutSeconds: 180 },
  supportedEfforts: [],
};
let catalog: ModelCatalog = {
  revision: 1,
  defaultSource: 'personal',
  defaultProfileId: 'a',
  items: [profile],
  nextCursor: null,
};

if (new URLSearchParams(location.search).has('empty')) {
  catalog = { ...catalog, defaultSource: null, defaultProfileId: null, items: [] };
}

let providers: Awaited<ReturnType<ModelProfilesApi['listProviders']>>['items'] = [
  {
    id: 'p',
    name: '服务商 A',
    apiStyle: 'responses',
    baseUrl: 'https://example.test/v1',
    hasApiKey: true,
    revision: 1,
    useProxy: false,
    archived: false,
  },
];
const api: ModelProfilesApi = {
  list: async () => catalog,
  listProviders: async () => ({ revision: catalog.revision, items: providers }),
  createProvider: async input => {
    const created = {
      id: 'q',
      name: input.name,
      apiStyle: input.apiStyle,
      baseUrl: input.baseUrl,
      hasApiKey: !!input.apiKey,
      revision: 1,
      useProxy: input.useProxy,
      archived: false,
    };
    providers = [...providers, created];
    return created;
  },
  updateProvider: async () => {
    throw Error('not implemented');
  },
  archiveProvider: async () => {
    throw Error('not implemented');
  },
  create: async input => {
    if (!sessionStorage.getItem('synthetic-lost')) {
      sessionStorage.setItem('synthetic-lost', 'yes');
      throw Error('simulated lost response');
    }
    const created = { ...profile, id: 'b', name: input.name, modelName: input.modelName, providerId: input.providerId };
    catalog = { ...catalog, items: [...catalog.items, created] };
    return created;
  },
  update: async () => profile,
  selectDefault: async () => ({ source: 'personal', profileId: 'a' }),
  archive: async () => profile,
};
const rootRoute = createRootRoute({
  component: () => (
    <main className="mx-auto max-w-[640px] bg-kb-surface p-5 text-kb-fg">
      <ModelProfilesPanel api={api} scope="synthetic" />
    </main>
  ),
});
const router = createRouter({ routeTree: rootRoute });
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={new QueryClient()}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
);
