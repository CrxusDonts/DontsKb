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
const mode = new URLSearchParams(location.search).get('mode');
let publicationAttempts = 0;
let withdrew = false;
const withdrawalReceipts = new Map<string, unknown>();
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
    metadata: {
      title: '让个人知识库成为思考的花园',
      slug: 'thinking-garden',
      summary: '',
      tags: [{ name: '写作', slug: 'writing' }],
      pinned: false,
      coverAssetId: null,
      downloadAssetIds: [],
    },
    revision: 3,
    currentVersion: 1,
    status: 'published',
    slug: 'thinking-garden',
  },
  {
    id: '33333333-3333-4333-8333-333333333333',
    sourceDocumentId: null,
    metadata: {
      title: '在安静的写作里整理自己的思路',
      slug: 'quiet-writing',
      summary: '',
      tags: [{ name: '写作', slug: 'writing' }],
      pinned: false,
      coverAssetId: null,
      downloadAssetIds: [],
    },
    revision: 2,
    currentVersion: 2,
    status: 'withdrawn',
    slug: 'quiet-writing',
  },
];
if (new URLSearchParams(location.search).has('long-title')) posts[0]!.metadata.title = 'VeryLongArticleTitle'.repeat(8);
if (mode === 'tags' || mode === 'tag-conflict' || mode === 'tag-refresh-delayed') {
  posts[1]!.metadata.tags.push({ name: 'AI', slug: 'ai' });
  posts.push({
    ...posts[0]!,
    id: '44444444-4444-4444-8444-444444444444',
    sourceDocumentId: '55555555-5555-4555-8555-555555555555',
    metadata: {
      ...posts[0]!.metadata,
      title: 'AI 与写作的发布草稿',
      tags: [
        { name: 'AI', slug: 'ai' },
        { name: '写作', slug: 'writing' },
      ],
    },
    status: 'unpublished',
    slug: 'ai-writing',
    revision: 1,
    currentVersion: 0,
  });
}
if (mode === 'pagination') {
  const template = posts[0]!;
  posts.splice(
    0,
    posts.length,
    ...Array.from({ length: 1005 }, (_, i) => ({
      ...template,
      id: `10000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
      sourceDocumentId: i === 1004 ? null : template.sourceDocumentId,
      metadata: {
        ...template.metadata,
        title: i === 1004 ? '最后一篇来源已删除' : `分页文章 ${i + 1}`,
        tags: [{ name: '批量标签', slug: 'batch' }],
      },
      slug: `entry-${i + 1}`,
    })),
  );
}
let tagAttempts = 0;
let postReads = 0;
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
    if (mode === 'publish-refresh-failed' && publicationAttempts > 0)
      return Response.json({ detail: '模拟发布后读取失败' }, { status: 503 });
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
  if (path === '/api/v1/blog/publications') {
    if (mode === 'publish-unknown' && publicationAttempts++ === 0) throw new Error('模拟站点发布响应丢失');
    publicationAttempts++;
    return Response.json({
      ownerId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      revision: ++revision,
      version: 1,
      status: 'published',
      url: new URLSearchParams(location.search).get('blog'),
      publishedAt: new Date().toISOString(),
    });
  }
  if (path === '/api/v1/blog/tags') {
    if (mode === 'tag-refresh-delayed' && postReads++ > 0)
      await new Promise<void>(resolve => Object.assign(window, { releaseTagRead: resolve }));

    const params = new URL(request.url).searchParams;
    const grouped = new Map<string, { name: string; slug: string; names: string[]; count: number }>();
    for (const post of posts)
      for (const tag of post.metadata.tags) {
        const value = grouped.get(tag.slug) ?? { ...tag, names: [], count: 0 };
        value.count++;
        if (!value.names.includes(tag.name)) value.names.push(tag.name);
        grouped.set(tag.slug, value);
      }
    const items = [...grouped.values()]
      .filter(tag => [tag.slug, ...tag.names].some(text => text.includes(params.get('q') ?? '')))
      .sort((a, b) => a.slug.localeCompare(b.slug));
    const visible = items.filter(tag => tag.slug > (params.get('cursor') ?? ''));
    return Response.json({
      items: visible.slice(0, 50),
      total: items.length,
      nextCursor: visible.length > 50 ? visible[49]!.slug : null,
    });
  }
  if (path === '/api/v1/blog/posts') {
    if (mode === 'withdraw-refresh-failed' && withdrew)
      return Response.json({ detail: '模拟撤回后列表读取失败' }, { status: 503 });
    const params = new URL(request.url).searchParams;
    const matching = posts
      .filter(
        post =>
          (!params.get('tag') || post.metadata.tags.some(tag => tag.slug === params.get('tag'))) &&
          (!params.get('status') || post.status === params.get('status')) &&
          (!params.get('q') ||
            [post.metadata.title, ...post.metadata.tags.map(tag => tag.name)]
              .join(' ')
              .toLowerCase()
              .includes(params.get('q')!.toLowerCase())),
      )
      .sort((a, b) => a.id.localeCompare(b.id));
    const visible = matching.filter(post => post.id > (params.get('cursor') ?? ''));
    const limit = Number(params.get('limit') ?? 50);
    return Response.json({
      items: visible.slice(0, limit),
      total: matching.length,
      nextCursor: visible.length > limit ? visible[limit - 1]!.id : null,
    });
  }
  if (path.endsWith('/withdrawals')) {
    const previous = withdrawalReceipts.get(body.operationId);
    if (previous) return Response.json(previous);
    withdrew = true;
    const selected = posts.find(post => path.includes(post.id)) ?? posts[0]!;
    if (body.baseRevision !== selected.revision) return Response.json({ detail: 'stale revision' }, { status: 409 });
    selected.status = 'withdrawn';
    selected.revision++;
    const receipt = {
      ownerId: selected.id,
      revision: selected.revision,
      version: selected.currentVersion,
      status: 'withdrawn',
      url: null,
      publishedAt: null,
    };
    withdrawalReceipts.set(body.operationId, receipt);
    if (mode === 'withdraw-unknown') throw new Error('模拟撤回回执丢失');
    return Response.json(receipt);
  }
  if (path === '/api/v1/blog/tags/changes') {
    if (mode === 'tag-conflict' && tagAttempts++ === 0) {
      posts[0]!.revision++;
      return Response.json({ detail: '标签草稿已变化，请重新读取后重试。' }, { status: 409 });
    }
    const change = body as {
      slug: string;
      replacement: { name: string; slug: string } | null;
      posts: { id: string; baseRevision: number }[];
    };
    const matches = change.posts.map(value =>
      posts.find(
        post =>
          post.id === value.id &&
          post.revision === value.baseRevision &&
          post.metadata.tags.some(tag => tag.slug === change.slug),
      ),
    );
    if (matches.some(post => !post)) return Response.json({ detail: '发布草稿修订冲突' }, { status: 409 });
    for (const post of matches) {
      if (!post) continue;
      const updated = post.metadata.tags
        .map(tag => (tag.slug === change.slug ? change.replacement : tag))
        .filter((tag): tag is { name: string; slug: string } => tag !== null);
      post.metadata = { ...post.metadata, tags: [...new Map(updated.map(tag => [tag.slug, tag])).values()] };
      post.revision++;
    }
    return Response.json(matches);
  }
  if (path === '/api/v1/assets/config') return Response.json({ directUpload: false });
  if (path === '/api/v1/assets' && request.method === 'POST') {
    if (uploads++ === 0) return Response.json({ detail: '模拟上传失败' }, { status: 500 });
    return Response.json({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' });
  }
  if (path === '/api/v1/navigation') return Response.json({ favorites: [], recent: [] });
  if (path === '/api/v1/documents/tree') return Response.json({ items: [] });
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
