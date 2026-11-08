import { createBackendClient } from '@dontskb/api-client';
import { type EditorDocument, extractPlainText } from '@dontskb/editor';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useBackendClient } from '../../src/app/providers';
import { AssetContentProvider, createAssetContent } from '../../src/features/assets/asset-content';
import { createBlogApi } from '../../src/features/blog/blog-api';
import { PublishAction } from '../../src/features/blog/publish-dialog';
import { requireServerSaved } from '../../src/features/documents/document-operation-policy';
import { DocumentConflictError, SaveController } from '../../src/features/documents/save-controller';
import { MemoryDraftRepository } from '../support/memory-draft-repository';
import '../../src/styles/tailwind.css';
import '../../src/styles/tokens.css';
import '../../src/styles/workspace.css';
import '../../src/styles/desktop.css';
import '../../src/styles/html.css';

const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const postId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const previewId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const params = new URLSearchParams(location.search);
const mode = params.get('mode');
const origin = params.get('blog')!;
const audit: string[] = [];
let savedRevision = 1;
let content: EditorDocument = {
  type: 'doc',
  content: [{ type: 'paragraph', attrs: { blockId: 'p' }, content: [{ type: 'text', text: '初始正文' }] }],
};
const attachmentCount = Math.min(
  16,
  Math.max(0, Number(params.get('attachment-count') ?? (params.get('attachments') === '1' ? 16 : 0))),
);
if (attachmentCount > 0) {
  for (let index = 1; index <= attachmentCount; index++)
    content.content?.push({
      type: 'attachment',
      attrs: {
        blockId: `attachment-${index}`,
        assetId: `eeeeeeee-eeee-4eee-8eee-${String(index).padStart(12, '0')}`,
        filename: `附件-${index}.pdf`,
        mimeType: 'application/pdf',
        size: 100,
      },
    });
}
let post: Record<string, unknown> | null =
  mode === 'updated'
    ? {
        id: postId,
        sourceDocumentId: id,
        revision: 4,
        slug: 'fixed-address',
        status: 'published',
        currentVersion: 1,
        publishedAt: '2026-10-06T00:00:00.000Z',
        updatedAt: null,
        metadata: {
          title: '已公开的文章',
          slug: 'fixed-address',
          summary: '已公开的摘要',
          tags: [],
          pinned: false,
          coverAssetId: null,
          downloadAssetIds: [],
        },
      }
    : null;
let attempts = 0;
let uploadAttempts = 0;
let aiContent = '';
let aiStarted = 0;
let aiStopped = false;
const aiRunId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const operations: string[] = [];
Object.assign(window, { blogAudit: audit, blogOperations: operations });
const client = createBackendClient(location.origin, async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const path = new URL(request.url).pathname;
  const body = request.method === 'GET' || path.startsWith('/api/v1/assets') ? {} : await request.json();
  if (path === '/api/v1/blog/posts')
    return Response.json({ items: post ? [post] : [], total: post ? 1 : 0, nextCursor: null });
  if (path === '/api/v1/blog/tags') {
    if (mode === 'tag-lookup-pending') {
      const q = new URL(request.url).searchParams.get('q');
      if (q === '智能工具') {
        await new Promise<void>(resolve => Object.assign(window, { releaseTagLookup: resolve }));
        return Response.json({
          items: [{ name: '智能工具', slug: 'ai-tools', names: ['智能工具'], count: 1 }],
          total: 1,
          nextCursor: null,
        });
      }
      return Response.json({
        items: Array.from({ length: 50 }, (_, index) => ({
          name: `标签 ${index}`,
          slug: `tag-${index}`,
          names: [`标签 ${index}`],
          count: 1,
        })),
        total: 51,
        nextCursor: 'tag-49',
      });
    }
    return Response.json({ items: [], total: 0, nextCursor: null });
  }
  if (path.includes('/sources/')) {
    if (mode === 'source-refresh-failed' && post?.status === 'published')
      return Response.json({ detail: '模拟发布后刷新失败' }, { status: 503 });
    if (mode === 'load-failed') return Response.json({ detail: '模拟发布信息读取失败' }, { status: 503 });
    return Response.json({
      post,
      sourceRevision: savedRevision,
      sourceStatus: 'active',
      sourceTitle: '私人标题',
      publishedSourceRevision: null,
      origin: mode === 'origin-missing' ? null : origin,
    });
  }
  if (path === '/api/v1/settings')
    return Response.json({
      defaultModelId: 'fixture-model',
      connections: [{ enabled: true, apiKeyConfigured: true, models: [{ id: 'fixture-model', enabled: true }] }],
    });
  if (path === '/api/v1/agent/conversations') {
    audit.push('ai:create');
    return Response.json({ id: body.clientOperationId });
  }
  if (path.endsWith('/messages')) {
    audit.push('ai:send');
    if (mode === 'ai-unavailable') return Response.json({ detail: '模拟 AI 暂时不可用' }, { status: 503 });
    aiContent = extractPlainText(body.contexts[0].content);
    aiStarted = Date.now();
    return Response.json({ id: aiRunId });
  }
  if (path.endsWith('/cancel')) {
    audit.push('ai:cancel');
    aiStopped = true;
    return Response.json({});
  }
  if (path.startsWith('/api/v1/agent/conversations/'))
    return Response.json({
      runs: [
        {
          id: aiRunId,
          status: aiStopped
            ? 'cancelled'
            : mode === 'ai-slow' && Date.now() - aiStarted < 2000
              ? 'running'
              : 'completed',
        },
      ],
      messages: [
        {
          runId: aiRunId,
          role: 'assistant',
          text: JSON.stringify({
            title: '让知识成为思考的花园',
            summary: `AI 整理：${aiContent}`,
            slug: 'thinking-garden',
            tags: ['写作', '知识管理'],
          }),
        },
      ],
    });
  if (path === '/api/v1/assets/config') return Response.json({ directUpload: false });
  if (path === '/api/v1/assets') {
    audit.push('cover:upload');
    if (uploadAttempts++ === 0) return Response.json({ detail: '模拟封面上传失败' }, { status: 500 });
    return Response.json({ id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee' });
  }
  if (path.endsWith('/posts/drafts')) {
    audit.push('metadata-save');
    Object.assign(window, { savedBlogMetadata: body.metadata });
    post = {
      id: postId,
      sourceDocumentId: id,
      revision: Number(post?.revision ?? 0) + 1,
      metadata: body.metadata,
      slug: null,
      status: 'unpublished',
      currentVersion: 0,
      publishedAt: null,
      updatedAt: null,
    };
    return Response.json(post);
  }
  if (path.endsWith('/previews')) {
    audit.push(`prepare:${body.sourceRevision}`);
    if (body.sourceRevision !== savedRevision) return Response.json({ detail: 'stale save' }, { status: 409 });
    const metadata =
      body && (post?.metadata as { title: string; slug: string; summary: string; tags: never[]; pinned: boolean });
    return Response.json({
      id: previewId,
      ownerId: postId,
      kind: 'post',
      baseRevision: post?.revision,
      sourceRevision: savedRevision,
      version: 1,
      expiresAt: new Date(Date.now() + 60000).toISOString(),
      article: {
        id: postId,
        ...metadata,
        cover: null,
        publishedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        readingMinutes: 1,
        html: `<p>${extractPlainText(content).replace(/</g, '&lt;')}</p>`,
        headings: [],
        rendererVersion: 1,
      },
      site: null,
      previousHtml: mode === 'updated' ? '<p>上一版公开正文</p>' : null,
      warnings: [{ blockId: 'private', code: 'private-attachment', message: '这份附件不会公开' }],
      resources: [],
    });
  }
  if (path.endsWith('/publications')) {
    operations.push(body.operationId);
    audit.push('publish');
    const attempt = attempts++;
    if (mode === 'known-rejection' && attempt === 0)
      return Response.json({ detail: '正文已变化，请重新预览' }, { status: 409 });
    if (!['success', 'source-refresh-failed', 'updated', 'known-rejection'].includes(mode ?? '') && attempt === 0)
      throw new Error('模拟响应丢失，请重试');
    post = {
      ...post,
      revision: 3,
      slug: (post?.metadata as { slug: string } | undefined)?.slug ?? 'thinking-garden',
      status: 'published',
    };
    return Response.json({
      ownerId: postId,
      revision: 3,
      version: 1,
      status: 'published',
      url: `${origin}/blog/${params.has('long-url') ? 'chord-plugin-facets-services-cross-runtime-state-b6da974904654418bfe5191541f83095' : 'fixture'}`,
      publishedAt: new Date().toISOString(),
    });
  }
  throw new Error(`Unexpected fixture request ${request.method} ${path}`);
});
const pixels = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0d8AAAAASUVORK5CYII='),
  c => c.charCodeAt(0),
);
const assets = createAssetContent({
  fetch: async () => new Response(new Blob([pixels], { type: 'image/png' })),
  createObjectURL: blob => URL.createObjectURL(blob),
  revokeObjectURL: url => URL.revokeObjectURL(url),
  subscribe: () => () => {},
});
function Fixture() {
  const defaultClient = useBackendClient();
  useMemo(() => Object.assign(defaultClient, { GET: client.GET, POST: client.POST, PUT: client.PUT }), [defaultClient]);
  const [value, setValue] = useState(content);
  const api = useMemo(() => createBlogApi(client), []);
  const controller = useMemo(
    () =>
      new SaveController({
        documentId: id,
        revision: 1,
        delayMs: 60000,
        drafts: new MemoryDraftRepository(),
        api: {
          updateDocument: async update => {
            audit.push('source-save');
            await new Promise(resolve => setTimeout(resolve, 100));
            if (mode === 'conflict') throw new DocumentConflictError();
            if (mode === 'offline') throw new Error('offline');
            content = update.content;
            return { revision: ++savedRevision };
          },
        },
      }),
    [],
  );
  return (
    <div style={{ padding: 30 }}>
      <h1>隔离发布验收</h1>
      <label>
        文章正文
        <textarea
          value={extractPlainText(value)}
          onChange={event => {
            const next: EditorDocument = {
              type: 'doc',
              content: [
                { type: 'paragraph', attrs: { blockId: 'p' }, content: [{ type: 'text', text: event.target.value }] },
              ],
            };
            setValue(next);
            audit.push('draft-local');
            void controller.edit(next);
          }}
        />
      </label>
      <PublishAction
        documentId={id}
        title="私人标题"
        content={value}
        apiOverride={api}
        beforePublish={async () => {
          await requireServerSaved(controller, 'publish');
          return controller.state().revision;
        }}
      />
    </div>
  );
}
const route = createRootRoute({ component: Fixture });
const router = createRouter({ routeTree: route, history: createMemoryHistory({ initialEntries: ['/'] }) });
createRoot(document.getElementById('root')!).render(
  <AssetContentProvider value={assets}>
    <RouterProvider router={router} />
  </AssetContentProvider>,
);
