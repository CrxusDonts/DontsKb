import { createBackendClient } from '@dontskb/api-client';
import { createEmptyDocument } from '@dontskb/editor';
import { expect, it } from 'vitest';
import { createBlogApi } from '../../../../src/features/blog/blog-api';

const content = createEmptyDocument('about');
const draft = {
  siteKey: 'alice',
  name: 'Alice',
  tagline: '',
  role: '',
  introduction: '',
  about: content,
  avatarAssetId: null,
  links: [],
};
const metadata = {
  title: 'Post',
  slug: 'post',
  summary: '',
  tags: [],
  pinned: false,
  coverAssetId: null,
  downloadAssetIds: [],
};
const site = {
  id: 'site-1',
  ownerId: 'alice',
  revision: 2,
  draft: { ...draft, about: { schemaVersion: 4, editor: content } },
  currentVersionId: null,
};
const post = {
  id: 'post-1',
  ownerId: 'alice',
  siteId: 'site-1',
  sourceDocumentId: 'doc-1',
  revision: 3,
  metadata,
  currentVersionId: null,
  fixedSlug: null,
  publishedAt: null,
};
const success = (data: unknown) => Response.json({ code: 'success', desc: '成功', data });
it('keeps native About JSON and uses real site/save/prepare/confirm stages without publishing on save', async () => {
  const requests: Request[] = [];
  const api = createBlogApi(
    createBackendClient('https://api.test', async input => {
      const request = input as Request;
      requests.push(request.clone());
      if (request.url.endsWith('/publications'))
        return success({
          ownerId: 'site-1',
          revision: 3,
          versionId: 'version-1',
          version: 1,
          status: 'published',
          url: '/blog/alice',
          publishedAt: '2026-11-07T00:00:00Z',
        });
      if (request.url.endsWith('/previews'))
        return success({
          preview: {
            id: 'preview-1',
            ownerId: 'alice',
            kind: 'site',
            baseRevision: 2,
            siteRevision: 2,
            site: site.draft,
            projection: { html: '<p>About</p>', text: 'About', headings: [], warnings: [] },
            resources: [],
            version: 1,
            expiresAt: '2026-11-07T00:10:00Z',
          },
          html: '<p>About</p>',
        });
      return success(site);
    }),
    { publicOrigin: 'https://web.test' },
  );
  expect((await api.site()).site!.draft.about).toEqual(content);
  await api.saveSite(1, draft);
  expect(requests).toHaveLength(2);
  expect(await requests[1]!.json()).toEqual({ baseRevision: 1, draft: site.draft });
  const preview = await api.prepareSite(2);
  expect(preview.id).toBe('preview-1');
  const receipt = await api.publish({ previewId: preview.id, operationId: 'operation-1' });
  expect(receipt.url).toBe('https://web.test/blog/alice');
  expect(await requests[3]!.json()).toEqual({ previewId: 'preview-1', operationId: 'operation-1' });
});
it('adapts real post pages and pointer state without inventing a numeric current version or edit timestamp', async () => {
  const api = createBlogApi(
    createBackendClient('https://api.test', async () => success({ items: [post], total: 41, page: 2, pageSize: 20 })),
    { publicOrigin: 'https://web.test' },
  );
  const result = await api.posts({ cursor: '2' });
  expect(result.nextCursor).toBe('3');
  expect(result.items[0]!.status).toBe('unpublished');
  expect(result.items[0]).not.toHaveProperty('currentVersion');
  expect(result.items[0]).not.toHaveProperty('updatedAt');
});
it('keeps server rejection visible instead of returning a synthetic site or a successful publication', async () => {
  const api = createBlogApi(
    createBackendClient('https://api.test', async () =>
      Response.json({ code: 'revision_conflict', desc: '预览已变化', data: null }, { status: 409 }),
    ),
    { publicOrigin: 'https://web.test' },
  );
  await expect(api.publish({ previewId: 'preview', operationId: 'operation' })).rejects.toMatchObject({
    status: 409,
    message: '预览已变化',
  });
});
it('reads the server-paginated tag directory and sends a single atomic revision-bound change without publishing', async () => {
  const requests: Request[] = [];
  const api = createBlogApi(
    createBackendClient('https://api.test', async input => {
      const request = input as Request;
      requests.push(request.clone());
      return request.method === 'GET'
        ? success({
            items: [{ name: '写作', slug: 'writing', names: ['写作'], count: 2 }],
            total: 101,
            page: 2,
            pageSize: 50,
          })
        : success([post]);
    }),
    { publicOrigin: 'https://web.test' },
  );
  const page = await api.tags({ q: '写', cursor: '2' });
  expect(page.nextCursor).toBe('3');
  expect(new URL(requests[0]!.url).searchParams.get('page')).toBe('2');
  const body = { slug: 'writing', replacement: null, posts: [{ id: 'post-1', baseRevision: 3 }] };
  await api.changeTags(body);
  expect(requests[1]!.url).toBe('https://api.test/api/v1/publishing/tags/changes');
  expect(await requests[1]!.json()).toEqual(body);
  expect(requests).toHaveLength(2);
});
it('obtains the native public reader origin from authenticated deployment information rather than its Java API port', async () => {
  const { configurePlatform, getPlatform } = await import('../../../../src/platform/runtime');
  const previous = getPlatform();
  configurePlatform({
    kind: 'mobile',
    apiOrigin: 'http://127.0.0.1:8080',
    fetch: previous.fetch,
    storage: previous.storage,
  });
  try {
    const requests: string[] = [];
    const api = createBlogApi(
      createBackendClient('http://127.0.0.1:8080', async input => {
        const url = (input as Request).url;
        requests.push(url);
        if (url.endsWith('/application')) return success({ webOrigin: 'https://notes.example' });
        return success({ ownerId: 'site-1', revision: 3, version: 1, status: 'published', url: '/blog/alice/post' });
      }),
    );
    expect((await api.publish({ previewId: 'preview', operationId: 'operation' })).url).toBe(
      'https://notes.example/blog/alice/post',
    );
    expect(requests).toContain('http://127.0.0.1:8080/api/v1/application');
  } finally {
    configurePlatform(previous);
  }
});
