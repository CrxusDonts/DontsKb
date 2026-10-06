import type { ActorContext } from '@dontskb/shared';
import { describe, expect, it } from 'vitest';
import type {
  PublishingPort,
  PublishingTransaction,
} from '../../../../src/modules/publishing/application/publishing-port';
import { PublishingService } from '../../../../src/modules/publishing/application/publishing-service';
import type { OperationRecord, PostRecord, PreviewRecord } from '../../../../src/modules/publishing/domain/blog';

const actor = {
  workspaceId: '11111111-1111-4111-8111-111111111111',
  userId: '22222222-2222-4222-8222-222222222222',
} as ActorContext;
const metadata = {
  title: '公开标题',
  slug: 'article',
  summary: '',
  tags: [],
  pinned: false,
  coverAssetId: null,
  downloadAssetIds: [],
};
function setup() {
  const post: PostRecord = {
    id: '33333333-3333-4333-8333-333333333333',
    workspaceId: actor.workspaceId,
    sourceDocumentId: '44444444-4444-4444-8444-444444444444',
    revision: 1,
    metadata,
    slug: null,
    status: 'unpublished',
    currentVersion: 0,
    publishedAt: null,
    updatedAt: null,
  };
  const source = {
    id: post.sourceDocumentId!,
    title: '私有标题',
    revision: 3,
    status: 'active' as const,
    contentSchemaVersion: 8,
    content: {
      type: 'doc' as const,
      content: [{ type: 'paragraph', attrs: { blockId: 'private' }, content: [{ type: 'text', text: '旧的正文' }] }],
    },
  };
  const projection = {
    html: '<p>旧的正文</p>',
    text: '旧的正文',
    anchors: {},
    headings: [],
    resources: [],
    warnings: [],
    rendererVersion: 1,
    readingMinutes: 1,
  };
  const preview: PreviewRecord = {
    id: '55555555-5555-4555-8555-555555555555',
    workspaceId: actor.workspaceId,
    actorId: actor.userId,
    kind: 'post',
    ownerId: post.id,
    baseRevision: 1,
    source: structuredClone(source),
    metadata,
    siteDraft: null,
    site: null,
    projection,
    resources: [],
    links: [],
    version: 1,
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    committed: false,
  };
  const operations = new Map<string, OperationRecord>();
  const versions: unknown[] = [];
  const site = {
    id: '88888888-8888-4888-8888-888888888888',
    workspaceId: actor.workspaceId,
    revision: 1,
    currentVersion: 0,
    published: null,
    draft: {
      name: '我的站点',
      tagline: '',
      role: '',
      introduction: '简介',
      about: source.content,
      avatarAssetId: null,
      links: [],
    },
  };
  const posts = new Map([[post.id, post]]);
  const tx = {
    site: async () => site,
    saveSite: async (value: typeof site) => {
      Object.assign(site, value);
    },
    postForSource: async () => null,
    post: async (id: string) => posts.get(id) ?? null,
    source: async () => source,
    preview: async () => preview,
    savePost: async (value: PostRecord) => {
      Object.assign(posts.get(value.id)!, value);
    },
    savePreview: async (value: PreviewRecord) => {
      Object.assign(preview, value);
    },
    saveVersion: async (value: unknown) => {
      versions.push(value);
    },
    retain: async () => {},
    releasePreview: async () => {},
    asset: async () => null,
    operation: async (_actor: string, id: string) => operations.get(id) ?? null,
    saveOperation: async (value: OperationRecord) => {
      operations.set(value.operationId, value);
    },
  } as unknown as PublishingTransaction;
  const port = {
    transaction: async <T>(_workspace: string, work: (value: PublishingTransaction) => Promise<T>) => work(tx),
  } as PublishingPort;
  return {
    service: new PublishingService(port, 'https://blog.example', 'https://private.example'),
    post,
    posts,
    source,
    preview,
    versions,
    site,
  };
}
describe('manual publishing', () => {
  it('prepares an exact source revision without exposing it until the user confirms', async () => {
    const { service, post, source } = setup();
    const result = await service.preparePost(actor, { postId: post.id, baseRevision: 1, sourceRevision: 3 });
    expect(result).toMatchObject({
      kind: 'post',
      source: { revision: 3 },
      projection: { html: expect.stringContaining('旧的正文') },
    });
    expect(post.status).toBe('unpublished');
    source.revision++;
    await expect(
      service.preparePost(actor, { postId: post.id, baseRevision: 1, sourceRevision: 3 }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });
  it('prepares site introduction with escaped author text and requires confirmation', async () => {
    const { service, site } = setup();
    const result = await service.prepareSite(actor, { baseRevision: 1 });
    expect(result).toMatchObject({
      kind: 'site',
      site: { name: '我的站点', introduction: '简介', aboutHtml: expect.stringContaining('旧的正文') },
    });
    expect(site.published).toBeNull();
  });
  it('commits the prepared snapshot only on confirmation and replays lost responses before current checks', async () => {
    const { service, post, source, preview, versions } = setup();
    const request = { previewId: preview.id, operationId: '66666666-6666-4666-8666-666666666666' };
    expect(post.status).toBe('unpublished');
    const receipt = await service.publish(actor, request);
    expect(post.status).toBe('published');
    expect(receipt).toMatchObject({ url: 'https://blog.example/blog/article', version: 1, revision: 2 });
    source.revision = 100;
    preview.expiresAt = new Date(0).toISOString();
    expect(await service.publish(actor, request)).toEqual(receipt);
    expect(versions).toHaveLength(1);
    await expect(
      service.publish(actor, { ...request, previewId: '77777777-7777-4777-8777-777777777777' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });
  it.each(['source', 'post', 'expired', 'actor'])(
    'rejects an outdated or unauthorized %s preview without switching the public version',
    async kind => {
      const { service, post, source, preview, versions } = setup();
      if (kind === 'source') source.revision++;
      if (kind === 'post') post.revision++;
      if (kind === 'expired') preview.expiresAt = new Date(0).toISOString();
      if (kind === 'actor') preview.actorId = 'other';
      await expect(
        service.publish(actor, { previewId: preview.id, operationId: '66666666-6666-4666-8666-666666666666' }),
      ).rejects.toMatchObject({ code: kind === 'actor' ? 'NOT_FOUND' : 'CONFLICT' });
      expect(post.status).toBe('unpublished');
      expect(versions).toHaveLength(0);
    },
  );
  it('withdraws without requiring the deleted source and preserves the published revision for history', async () => {
    const { service, post, preview } = setup();
    await service.publish(actor, { previewId: preview.id, operationId: '66666666-6666-4666-8666-666666666666' });
    post.sourceDocumentId = null;
    const receipt = await service.withdraw(actor, post.id, {
      baseRevision: 2,
      operationId: '77777777-7777-4777-8777-777777777777',
    });
    expect(receipt).toMatchObject({ status: 'withdrawn', revision: 3 });
    expect(post.status).toBe('withdrawn');
    expect(post.currentVersion).toBe(1);
  });
});

describe('blog tag draft changes', () => {
  const oldTag = { name: '旧标签', slug: 'old' };
  const targetTag = { name: '目标标签', slug: 'target' };
  function tagged() {
    const fixture = setup();
    fixture.post.metadata = { ...metadata, summary: '保留摘要', pinned: true, tags: [oldTag] };
    return fixture;
  }
  function request(post: PostRecord, replacement: typeof oldTag | null) {
    return { slug: 'old', replacement, posts: [{ id: post.id, baseRevision: post.revision }] };
  }
  it('renames the draft label while preserving URLs, source, prepared and public snapshots', async () => {
    const { service, post, source, preview, versions } = tagged();
    await service.publish(actor, { previewId: preview.id, operationId: '66666666-6666-4666-8666-666666666666' });
    const before = structuredClone({ post, source, preview, versions });
    const changed = await service.changeTags(actor, request(post, { name: '新标签', slug: 'old' }));
    expect(changed).toEqual([
      { ...before.post, revision: 3, metadata: { ...before.post.metadata, tags: [{ name: '新标签', slug: 'old' }] } },
    ]);
    expect(post).toEqual(changed[0]);
    expect({ source, preview, versions }).toEqual({
      source: before.source,
      preview: before.preview,
      versions: before.versions,
    });
  });
  it('merges at the 20-tag limit, deduplicates the target and uses its canonical name', async () => {
    const { service, post } = tagged();
    const others = Array.from({ length: 18 }, (_, index) => ({ name: `保留${index}`, slug: `keep-${index}` }));
    post.metadata.tags = [{ name: '旧目标名称', slug: 'target' }, ...others, oldTag];
    const changed = await service.changeTags(actor, request(post, targetTag));
    expect(changed[0]!.metadata.tags).toEqual([targetTag, ...others]);
    expect(changed[0]!.revision).toBe(2);
  });
  it('replaces a label absent from the other tags and preserves their order', async () => {
    const { service, post } = tagged();
    post.metadata.tags = [oldTag, { name: '保留', slug: 'keep' }];
    const changed = await service.changeTags(actor, request(post, targetTag));
    expect(changed[0]!.metadata.tags).toEqual([targetTag, { name: '保留', slug: 'keep' }]);
  });
  it('removes only the selected draft tag', async () => {
    const { service, post } = tagged();
    post.metadata.tags = [targetTag, oldTag];
    const changed = await service.changeTags(actor, request(post, null));
    expect(changed[0]!.metadata.tags).toEqual([targetTag]);
    expect(changed[0]!.revision).toBe(2);
  });
  it.each(['revision', 'missing', 'workspace', 'tag'])(
    'rejects the entire batch before writing when a later post has a %s mismatch',
    async kind => {
      const { service, post, posts } = tagged();
      const second: PostRecord = { ...structuredClone(post), id: '77777777-7777-4777-8777-777777777777' };
      if (kind === 'revision') second.revision++;
      if (kind === 'workspace') second.workspaceId = '88888888-8888-4888-8888-888888888888';
      if (kind === 'tag') second.metadata.tags = [targetTag];
      if (kind !== 'missing') posts.set(second.id, second);
      const before = structuredClone([...posts.values()]);
      await expect(
        service.changeTags(actor, {
          ...request(post, null),
          posts: [
            { id: post.id, baseRevision: 1 },
            { id: second.id, baseRevision: 1 },
          ],
        }),
      ).rejects.toMatchObject({ code: ['missing', 'workspace'].includes(kind) ? 'NOT_FOUND' : 'CONFLICT' });
      expect([...posts.values()]).toEqual(before);
    },
  );
  it('rejects repeated post IDs without changing the draft', async () => {
    const { service, post } = tagged();
    const before = structuredClone(post);
    const input = request(post, null);
    input.posts.push(input.posts[0]!);
    await expect(service.changeTags(actor, input)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(post).toEqual(before);
  });
  it.each([
    { slug: 'invalid slug' },
    { replacement: undefined },
    { replacement: { name: '', slug: 'valid' } },
    { replacement: { name: 'valid', slug: 'INVALID' } },
    { posts: [] },
    { posts: [{ id: 'bad', baseRevision: 1 }] },
    { posts: [{ id: '33333333-3333-4333-8333-333333333333', baseRevision: 0 }] },
    { posts: [{ id: '33333333-3333-4333-8333-333333333333', baseRevision: 1.5 }] },
    { posts: Array.from({ length: 1001 }, () => ({ id: '33333333-3333-4333-8333-333333333333', baseRevision: 1 })) },
  ])('rejects malformed batch input %#', async invalid => {
    const { service, post } = tagged();
    await expect(service.changeTags(actor, { ...request(post, null), ...invalid })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    expect(post.revision).toBe(1);
  });
});
