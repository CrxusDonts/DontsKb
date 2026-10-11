import { createApiClient } from '@dontskb/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { useMemo } from 'react';
import { createRoot } from 'react-dom/client';
import { useApiClient } from '../../src/app/providers';
import { SettingsPage } from '../../src/features/settings/settings-page';
import '../../src/styles/tokens.css';
import '../../src/styles/tailwind.css';
import '../../src/styles/workspace.css';
import '../../src/styles/html.css';

// Synthetic transport only. This fixture never reads or writes an actual workspace.
let treeAttempts = 0;
let importCommits = 0;
let failNextTreeRead = false;
Object.defineProperty(window, 'settingsUxAudit', {
  get: () => ({
    treeAttempts,
    importCommits,
    settingsSaves,
    savedMaxResults: fixtureSettings.tavily.maxResults,
    failNextTreeRead: () => {
      failNextTreeRead = true;
    },
  }),
});
let settingsSaves = 0;
let fixtureSettings = {
  encryptionAvailable: true,
  updatedAt: null,
  defaultModelId: 'example-model',
  connections: [
    {
      id: 'example-connection',
      name: '示例连接',
      baseUrl: 'https://example.com',
      protocol: 'responses',
      enabled: true,
      apiKeyConfigured: new URLSearchParams(location.search).has('configured'),
      models: [
        {
          id: 'example-model',
          name: '示例模型',
          enabled: true,
          supportsImages: true,
          supportsReasoning: false,
          contextWindow: 32768,
          maxOutputTokens: 4096,
        },
      ],
    },
  ],
  tavily: {
    enabled: false,
    apiKeyConfigured: false,
    searchDepth: 'basic',
    maxResults: 5,
    includeDomains: [],
    excludeDomains: [],
  },
  langfuse: {
    enabled: false,
    baseUrl: 'https://jp.cloud.langfuse.com',
    publicKeyConfigured: false,
    secretKeyConfigured: false,
    captureContent: false,
  },
};
const devices: { id: string; clientName: string; createdAt: string; expiresAt: string; revokedAt: string | null }[] = [
  {
    id: 'fixture-cli',
    clientName: '我的 Mac · CLI',
    createdAt: '2026-01-01T00:00:00Z',
    expiresAt: '2099-01-01T00:00:00Z',
    revokedAt: null,
  },
  {
    id: 'expired-cli',
    clientName: '旧设备',
    createdAt: '2020-01-01T00:00:00Z',
    expiresAt: '2020-02-01T00:00:00Z',
    revokedAt: null,
  },
];
const fixtureApi = createApiClient(location.origin, async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const path = new URL(request.url).pathname;
  if (path === '/api/v1/settings') {
    if (new URLSearchParams(location.search).has('settings-error'))
      return Response.json({ detail: '模拟读取失败' }, { status: 503 });
    if (request.method === 'PUT') {
      const change = await request.json();
      settingsSaves++;
      fixtureSettings = {
        ...fixtureSettings,
        ...change,
        connections: change.connections.map(
          (connection: (typeof fixtureSettings.connections)[number] & { apiKey?: string | null }) => {
            const saved = fixtureSettings.connections.find(item => item.id === connection.id);
            const { apiKey, ...rest } = connection;
            return { ...rest, apiKeyConfigured: apiKey === null ? false : Boolean(apiKey || saved?.apiKeyConfigured) };
          },
        ),
      };
    }
    return Response.json(fixtureSettings);
  }
  if (path === '/api/v1/auth/devices')
    return Response.json({ items: new URLSearchParams(location.search).has('no-devices') ? [] : devices });
  if (path.endsWith('/revoke')) {
    const selected = devices.find(item => path.includes(item.id));
    if (selected) selected.revokedAt = new Date().toISOString();
    return Response.json({ success: true });
  }
  if (path === '/api/v1/navigation') return Response.json({ favorites: [], recent: [] });
  if (path === '/api/v1/documents/tree') {
    treeAttempts++;
    if (failNextTreeRead) {
      failNextTreeRead = false;
      return Response.json({ detail: '模拟页面列表读取失败' }, { status: 500 });
    }
    return Response.json({
      items: [
        {
          id: 'example-page',
          workspaceId: 'example-workspace',
          title: '示例页面',
          parentId: null,
          sortOrder: 'a',
          revision: 1,
        },
      ],
    });
  }
  if (path === '/api/v1/imports/preview')
    return Response.json({
      documents: [{ path: 'note.md', title: '导入示例', parentPath: null, tags: [] }],
      assetCount: 0,
      warnings: [],
    });
  if (path === '/api/v1/imports/workspace') {
    importCommits++;
    return Response.json({ detail: '模拟结果未知' }, { status: 500 });
  }
  return Response.json({ detail: 'fixture endpoint unavailable' }, { status: 404 });
});
function Fixture() {
  const api = useApiClient();
  useMemo(() => Object.assign(api, { GET: fixtureApi.GET, PUT: fixtureApi.PUT, POST: fixtureApi.POST }), [api]);
  return <SettingsPage />;
}
const route = createRootRoute({ component: Fixture });
const router = createRouter({ routeTree: route, history: createMemoryHistory({ initialEntries: ['/'] }) });
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
);
