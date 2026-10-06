import { createApiClient } from '@dontskb/api-client';
import { type EditorDocument, extractPlainText } from '@dontskb/editor';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createBlogApi } from '../../src/features/blog/blog-api';
import { PublishAction } from '../../src/features/blog/publish-dialog';
import { requireServerSaved } from '../../src/features/documents/document-operation-policy';
import { DocumentConflictError, SaveController } from '../../src/features/documents/save-controller';
import { MemoryDraftRepository } from '../support/memory-draft-repository';
import '../../src/styles/tailwind.css';
import '../../src/styles/tokens.css';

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
let post: Record<string, unknown> | null = null;
let attempts = 0;
const operations: string[] = [];
Object.assign(window, { blogAudit: audit, blogOperations: operations });
const client = createApiClient(location.origin, async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const path = new URL(request.url).pathname;
  const body = request.method === 'GET' ? {} : await request.json();
  if (path.includes('/sources/'))
    return Response.json({
      post,
      sourceRevision: savedRevision,
      sourceStatus: 'active',
      sourceTitle: '私人标题',
      publishedSourceRevision: null,
      origin,
    });
  if (path.endsWith('/posts/drafts')) {
    audit.push('metadata-save');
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
      previousHtml: null,
      warnings: [],
      resources: [],
    });
  }
  if (path.endsWith('/publications')) {
    operations.push(body.operationId);
    audit.push('publish');
    if (attempts++ === 0) throw new Error('模拟响应丢失，请重试');
    post = { ...post, revision: 3, status: 'published' };
    return Response.json({
      ownerId: postId,
      revision: 3,
      version: 1,
      status: 'published',
      url: `${origin}/blog/fixture`,
      publishedAt: new Date().toISOString(),
    });
  }
  throw new Error(`Unexpected fixture request ${request.method} ${path}`);
});
function Fixture() {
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
createRoot(document.getElementById('root')!).render(<RouterProvider router={router} />);
