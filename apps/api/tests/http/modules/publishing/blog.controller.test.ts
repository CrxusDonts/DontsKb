import 'reflect-metadata';
import { Readable } from 'node:stream';
import { type INestApplication, type MiddlewareConsumer, Module, type NestModule, Scope } from '@nestjs/common';
import { REQUEST } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../../../../src/app.module';
import { DatabaseConnection } from '../../../../src/db/database-connection';
import { AssetService } from '../../../../src/modules/assets/application/asset-service';
import { AuthService } from '../../../../src/modules/identity/application/auth-service';
import { ACTOR_CONTEXT } from '../../../../src/modules/identity/identity.tokens';
import { AuthMiddleware } from '../../../../src/modules/identity/interfaces/http/auth.middleware';
import type {
  PublishingPort,
  PublishingTransaction,
} from '../../../../src/modules/publishing/application/publishing-port';
import { PublishingService } from '../../../../src/modules/publishing/application/publishing-service';
import type { PostRecord } from '../../../../src/modules/publishing/domain/blog';
import { BlogController } from '../../../../src/modules/publishing/interfaces/http/blog.controller';
import { PublicBlogController } from '../../../../src/modules/publishing/interfaces/http/public-blog.controller';
import { listenTestHttpApp, testActor } from '../../../support/http-testing';

const post = {
  id: '11111111-1111-4111-8111-111111111111',
  slug: 'article',
  title: '公开文章',
  summary: '摘要',
  tags: [],
  pinned: false,
  cover: null,
  publishedAt: '2026-10-06T00:00:00.000Z',
  updatedAt: '2026-10-06T00:00:00.000Z',
  readingMinutes: 1,
  html: '<p>公开正文</p>',
  headings: [],
  rendererVersion: 1,
  workspaceId: 'PRIVATE-WORKSPACE',
  sourceDocumentId: 'PRIVATE-DOCUMENT',
};
function draftPost(): PostRecord {
  return {
    id: post.id,
    workspaceId: testActor.workspaceId,
    sourceDocumentId: null,
    revision: 1,
    metadata: {
      title: '草稿文章',
      slug: 'article',
      summary: '',
      tags: [{ name: '旧标签', slug: 'old' }],
      pinned: false,
      coverAssetId: null,
      downloadAssetIds: [],
    },
    slug: 'article',
    status: 'published',
    currentVersion: 1,
    publishedAt: post.publishedAt,
    updatedAt: post.updatedAt,
  };
}
let managementPost = draftPost();
const port = {
  transaction: async <T>(workspaceId: string, work: (tx: PublishingTransaction) => Promise<T>): Promise<T> =>
    work({
      post: async (id: string) =>
        id === managementPost.id && workspaceId === managementPost.workspaceId ? managementPost : null,
      savePost: async (value: PostRecord) => {
        managementPost = value;
      },
    } as PublishingTransaction),
  publicPost: async (slug: string) => (slug === 'article' ? post : null),
  publicPosts: async () => ({ items: [post], page: 1, total: 1 }),
  publicSite: async () => ({
    name: '我的博客',
    tagline: '',
    role: '',
    introduction: '',
    aboutHtml: '',
    avatar: null,
    links: [],
    rendererVersion: 1,
  }),
  publicTags: async () => [],
  sitemapRanges: async () => [{ lower: null, upper: null }],
  sitemapEntries: async () => [{ slug: post.slug, updatedAt: post.updatedAt }],
  publicMedia: async () => null,
} as unknown as PublishingPort;
const assets = { streamPublicationAsset: vi.fn(async () => Readable.from(Buffer.from('avatar'))) };
const mediaPath =
  '/api/v1/public/blog/media/11111111-1111-4111-8111-111111111111/1/22222222-2222-4222-8222-222222222222';
const media = {
  assetId: post.id,
  workspaceId: testActor.workspaceId,
  filename: 'avatar.png',
  mimeType: 'image/png',
  size: 6,
  download: false,
  avatar: true,
};
@Module({
  controllers: [BlogController, PublicBlogController],
  providers: [
    {
      provide: PublishingService,
      useFactory: () => new PublishingService(port, 'https://blog.example', 'https://private.example'),
    },
    { provide: AssetService, useValue: assets },
    { provide: ACTOR_CONTEXT, scope: Scope.REQUEST, inject: [REQUEST], useFactory: () => testActor },
    AuthMiddleware,
    {
      provide: AuthService,
      useValue: {
        async authenticateIdentity(token: string) {
          if (token !== 'fixture') throw new Error('invalid');
          return { userId: testActor.userId, sessionId: 'session' };
        },
      },
    },
    {
      provide: DatabaseConnection,
      useValue: {
        db: {
          select: () => ({
            from: () => ({ where: () => ({ limit: async () => [{ workspaceId: testActor.workspaceId }] }) }),
          }),
        },
      },
    },
  ],
})
class ProbeModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    AppModule.prototype.configure.call(this, consumer);
  }
}
describe('blog HTTP privacy boundary', () => {
  let app: INestApplication;
  beforeEach(async () => {
    managementPost = draftPost();
    const module = await Test.createTestingModule({ imports: [ProbeModule] }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await listenTestHttpApp(app);
  });
  afterEach(async () => {
    await app?.close();
    vi.restoreAllMocks();
    assets.streamPublicationAsset.mockClear();
  });
  it('allows only enumerated anonymous GET routes and emits a public whitelist', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/public/blog/posts/article')
      .expect(200)
      .expect('Cache-Control', 'no-store');
    expect(response.body.title).toBe('公开文章');
    expect(JSON.stringify(response.body)).not.toContain('PRIVATE-');
    const list = await request(app.getHttpServer()).get('/api/v1/public/blog/posts').expect(200);
    expect(JSON.stringify(list.body)).not.toContain('PRIVATE-');
    await request(app.getHttpServer()).get('/api/v1/blog/site').expect(401);
    await request(app.getHttpServer()).post('/api/v1/blog/tags/changes').send({}).expect(401);
    await request(app.getHttpServer()).post('/api/v1/public/blog/posts').send({}).expect(401);
    await request(app.getHttpServer()).get('/api/v1/public/blog/private-probe').expect(401);
  });
  it.each(['archive', 'feed', 'sitemap', 'sitemap/entries'])(
    'allows anonymous GET %s without exposing writes',
    async path => {
      await request(app.getHttpServer())
        .get(`/api/v1/public/blog/${path}`)
        .expect(200)
        .expect('Cache-Control', 'no-store');
      await request(app.getHttpServer()).post(`/api/v1/public/blog/${path}`).send({}).expect(401);
      await request(app.getHttpServer()).get('/api/v1/blog/tags').expect(401);
    },
  );
  it('changes only authenticated draft tags and preserves the public article', async () => {
    const result = await request(app.getHttpServer())
      .post('/api/v1/blog/tags/changes')
      .set('Authorization', 'Bearer fixture')
      .send({ slug: 'old', replacement: { name: '新标签', slug: 'old' }, posts: [{ id: post.id, baseRevision: 1 }] })
      .expect(200)
      .expect('Cache-Control', 'no-store');
    expect(result.body).toMatchObject([
      { id: post.id, revision: 2, metadata: { tags: [{ name: '新标签', slug: 'old' }] }, currentVersion: 1 },
    ]);
    const publicResult = await request(app.getHttpServer()).get('/api/v1/public/blog/posts/article').expect(200);
    expect(publicResult.body.tags).toEqual([]);
    expect(publicResult.body.html).toBe('<p>公开正文</p>');
  });
  it.each([
    { posts: [] },
    { replacement: { name: '', slug: 'old' } },
    { posts: [{ id: post.id, baseRevision: 0 }] },
    { posts: [{ id: post.id, baseRevision: 1.5 }] },
    {
      posts: [
        { id: post.id, baseRevision: 1 },
        { id: post.id, baseRevision: 1 },
      ],
    },
    { replacement: undefined },
    { slug: 'invalid slug' },
    { posts: Array.from({ length: 1001 }, () => ({ id: post.id, baseRevision: 1 })) },
  ])('rejects malformed tag changes with a 400 problem response %#', async invalid => {
    const result = await request(app.getHttpServer())
      .post('/api/v1/blog/tags/changes')
      .set('Authorization', 'Bearer fixture')
      .send({ slug: 'old', replacement: null, posts: [{ id: post.id, baseRevision: 1 }], ...invalid })
      .expect(400);
    expect(result.body.code).toBe('INVALID_INPUT');
    expect(managementPost.revision).toBe(1);
  });
  it('returns a revision conflict before changing draft tags', async () => {
    const result = await request(app.getHttpServer())
      .post('/api/v1/blog/tags/changes')
      .set('Authorization', 'Bearer fixture')
      .send({ slug: 'old', replacement: null, posts: [{ id: post.id, baseRevision: 2 }] })
      .expect(409);
    expect(result.body.code).toBe('CONFLICT');
    expect(managementPost.revision).toBe(1);
  });
  it('returns the same 404 for withdrawn articles and guessed or old-version media', async () => {
    await request(app.getHttpServer()).get('/api/v1/public/blog/posts/withdrawn').expect(404);
    await request(app.getHttpServer())
      .get('/api/v1/public/blog/media/11111111-1111-4111-8111-111111111111/1/22222222-2222-4222-8222-222222222222')
      .expect(404);
  });
  it.each([
    { avatar: true, cache: 'private, max-age=86400' },
    { avatar: false, cache: 'private, no-cache' },
  ])('validates the current image publication before returning 304 (avatar: $avatar)', async ({ avatar, cache }) => {
    const lookup = vi.spyOn(port, 'publicMedia').mockResolvedValue({ ...media, avatar });
    const result = await request(app.getHttpServer()).get(mediaPath).expect(200).expect('Cache-Control', cache);
    const etag = result.headers.etag;
    if (!etag) throw new Error('Missing image ETag');
    const cached = await request(app.getHttpServer())
      .get(mediaPath)
      .set('If-None-Match', etag)
      .expect(304)
      .expect('Cache-Control', cache);
    expect(cached.text).toBe('');
    expect(assets.streamPublicationAsset).toHaveBeenCalledTimes(1);
    lookup.mockResolvedValue(null);
    await request(app.getHttpServer())
      .get(mediaPath)
      .set('If-None-Match', etag)
      .expect(404)
      .expect('Cache-Control', 'no-store');
  });
  it.each([
    { download: true, mimeType: 'image/png' },
    { download: false, mimeType: 'application/pdf' },
  ])('keeps downloads and non-image media uncached ($mimeType, download: $download)', async resource => {
    vi.spyOn(port, 'publicMedia').mockResolvedValue({ ...media, avatar: false, ...resource });
    const result = await request(app.getHttpServer()).get(mediaPath).expect(200).expect('Cache-Control', 'no-store');
    expect(result.headers.etag).toBeUndefined();
  });
  it('bounds anonymous search and pagination inputs', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/public/blog/search')
      .query({ q: '中'.repeat(101) })
      .expect(400);
    await request(app.getHttpServer()).get('/api/v1/public/blog/posts').query({ page: 0 }).expect(400);
    await request(app.getHttpServer()).get('/api/v1/public/blog/search').query({ q: '中文' }).expect(200);
  });
});
