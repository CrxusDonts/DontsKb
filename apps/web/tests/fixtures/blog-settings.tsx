import { createApiClient } from '@dontskb/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { useMemo } from 'react';
import { createRoot } from 'react-dom/client';
import { useApiClient } from '../../src/app/providers';
import { AssetContentProvider, createAssetContent } from '../../src/features/assets/asset-content';
import { SettingsPage } from '../../src/features/settings/settings-page';
import '../../src/styles/tokens.css';
import '../../src/styles/tailwind.css';
import '../../src/styles/workspace.css';
import '../../src/styles/desktop.css';
import '../../src/styles/html.css';

const image = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0d8AAAAASUVORK5CYII='),
  value => value.charCodeAt(0),
);
const assets = createAssetContent({
  fetch: async () => new Response(new Blob([image], { type: 'image/png' })),
  createObjectURL: blob => URL.createObjectURL(blob),
  revokeObjectURL: url => URL.revokeObjectURL(url),
  subscribe: () => () => {},
});
let revision = 2;
const draft = {
  name: 'Donts 的博客',
  tagline: '记录技术、产品和生活里的思考',
  role: '开发者 / 写作者',
  introduction: '慢慢写，认真想。这里记录我的学习、实践，以及那些值得留下来的想法。',
  about: {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: 'preserved-about' },
        content: [{ type: 'text', text: '保持好奇，持续记录。' }],
      },
    ],
  },
  avatarAssetId: null,
  links: [{ label: 'GitHub', url: 'https://github.com/example' }],
};
let stored = draft;
const posts = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    sourceDocumentId: '22222222-2222-4222-8222-222222222222',
    metadata: { title: '让个人知识库成为思考的花园' },
    revision: 3,
    currentVersion: 1,
    status: 'published',
    slug: 'thinking-garden',
  },
  {
    id: '33333333-3333-4333-8333-333333333333',
    sourceDocumentId: null,
    metadata: { title: '在安静的写作里整理自己的思路' },
    revision: 2,
    currentVersion: 2,
    status: 'withdrawn',
    slug: 'quiet-writing',
  },
];
const audit: { path: string; method: string; body?: unknown }[] = [];
let uploads = 0;
Object.assign(window, { settingsAudit: audit });
const fixtureApi = createApiClient(location.origin, async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const path = new URL(request.url).pathname;
  const body =
    ['PUT', 'POST'].includes(request.method) && !path.startsWith('/api/v1/assets') ? await request.json() : undefined;
  audit.push({ path, method: request.method, body });
  if (path === '/api/v1/blog/site') {
    if (request.method === 'PUT') {
      stored = body.draft;
      revision++;
      return Response.json({ revision });
    }
    return Response.json({
      origin: new URLSearchParams(location.search).get('blog') ?? 'http://localhost:4321',
      site: { revision, draft: stored },
    });
  }
  if (path === '/api/v1/blog/site/previews')
    return Response.json({
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      ownerId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      kind: 'site',
      baseRevision: revision,
      sourceRevision: null,
      version: 1,
      expiresAt: new Date(Date.now() + 60000).toISOString(),
      article: null,
      site: { ...stored, aboutHtml: '<p>保持好奇，持续记录。</p>', avatar: null, rendererVersion: 1 },
      previousHtml: null,
      warnings: [],
      resources: [],
    });
  if (path === '/api/v1/blog/publications')
    return Response.json({ revision: ++revision, version: 1, status: 'published' });
  if (path === '/api/v1/blog/posts') return Response.json(posts);
  if (path.endsWith('/withdrawals')) return Response.json({});
  if (path === '/api/v1/assets/config') return Response.json({ directUpload: false });
  if (path === '/api/v1/assets' && request.method === 'POST') {
    if (uploads++ === 0) return Response.json({ detail: '模拟上传失败' }, { status: 500 });
    return Response.json({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' });
  }
  if (path === '/api/v1/settings')
    return Response.json({
      encryptionAvailable: true,
      updatedAt: null,
      defaultModelId: null,
      connections: [],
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
    });
  return Response.json({ detail: 'fixture endpoint unavailable' }, { status: 404 });
});
function Fixture() {
  const api = useApiClient();
  // Only this synthetic fixture page replaces transport; production providers are unchanged.
  useMemo(() => Object.assign(api, { GET: fixtureApi.GET, PUT: fixtureApi.PUT, POST: fixtureApi.POST }), [api]);
  return <SettingsPage />;
}
const route = createRootRoute({ component: Fixture });
const router = createRouter({ routeTree: route, history: createMemoryHistory({ initialEntries: ['/'] }) });
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={new QueryClient()}>
    <AssetContentProvider value={assets}>
      <RouterProvider router={router} />
    </AssetContentProvider>
  </QueryClientProvider>,
);
