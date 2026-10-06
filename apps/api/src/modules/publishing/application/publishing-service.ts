import { createHash, randomUUID } from 'node:crypto';
import { parseVersionedDocument } from '@dontskb/editor';
import type { ActorContext } from '@dontskb/shared';
import { z } from 'zod';
import {
  metadataSchema,
  type PostRecord,
  type PreviewRecord,
  type PublicationReceipt,
  PublishingError,
  parsePublishingInput,
  siteDraftSchema,
} from '../domain/blog';
import { buildPostPreview, buildSitePreview } from './build-blog-preview';
import type { PublishingPort, PublishingTransaction } from './publishing-port';

const tagSchema = metadataSchema.shape.tags.element;
const tagChangeInput = z
  .object({
    slug: tagSchema.shape.slug,
    replacement: tagSchema.nullable(),
    posts: z
      .array(
        z
          .object({
            id: z.uuid().transform(value => value.toLowerCase()),
            baseRevision: z.number().int().positive(),
          })
          .strict(),
      )
      .min(1)
      .max(1000),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (new Set(value.posts.map(post => post.id)).size !== value.posts.length)
      ctx.addIssue({ code: 'custom', message: '文章不能重复。' });
  });
const publicationInput = z.object({ previewId: z.uuid(), operationId: z.uuid() }).strict();
const withdrawalInput = z.object({ baseRevision: z.number().int().positive(), operationId: z.uuid() }).strict();
const hash = (input: unknown) => createHash('sha256').update(JSON.stringify(input)).digest('hex');
export class PublishingService {
  constructor(
    readonly port: PublishingPort,
    readonly origin: string | null,
    readonly appOrigin: string,
  ) {}
  async preparePost(actor: ActorContext, raw: unknown): Promise<PreviewRecord> {
    this.configured();
    const input = parsePublishingInput(
      z
        .object({
          postId: z.uuid(),
          baseRevision: z.number().int().positive(),
          sourceRevision: z.number().int().positive(),
        })
        .strict(),
      raw,
    );
    return this.port.transaction(actor.workspaceId, async tx => {
      const post = await tx.post(input.postId);
      if (!post) throw new PublishingError('NOT_FOUND', '博客文章不存在。');
      if (post.revision !== input.baseRevision) throw new PublishingError('CONFLICT', '发布资料已变化。');
      const preview = await buildPostPreview(tx, actor, post, input.sourceRevision, this.appOrigin);
      await tx.savePreview(preview);
      await tx.retain({ previewId: preview.id }, preview.resources);
      return preview;
    });
  }
  async prepareSite(actor: ActorContext, raw: unknown): Promise<PreviewRecord> {
    this.configured();
    const input = parsePublishingInput(z.object({ baseRevision: z.number().int().positive() }).strict(), raw);
    return this.port.transaction(actor.workspaceId, async tx => {
      const site = await tx.site();
      if (!site || site.revision !== input.baseRevision)
        throw new PublishingError('CONFLICT', '站点资料已变化，请先保存。');
      const preview = await buildSitePreview(tx, actor, site, this.appOrigin);
      await tx.savePreview(preview);
      await tx.retain({ previewId: preview.id }, preview.resources);
      return preview;
    });
  }
  async site(actor: ActorContext) {
    return this.port.transaction(actor.workspaceId, async tx => ({ site: await tx.site(), origin: this.origin }));
  }
  async saveSiteDraft(actor: ActorContext, raw: unknown) {
    const input = parsePublishingInput(
      z.object({ baseRevision: z.number().int().nonnegative(), draft: siteDraftSchema }).strict(),
      raw,
    );
    try {
      parseVersionedDocument(input.draft.about, 8);
    } catch {
      throw new PublishingError('INVALID_INPUT', '关于页正文不符合内容格式。');
    }
    return this.port.transaction(actor.workspaceId, async tx => {
      const previous = await tx.site();
      if ((previous?.revision ?? 0) !== input.baseRevision) throw new PublishingError('CONFLICT', '站点资料已变化。');
      const site = {
        id: previous?.id ?? randomUUID(),
        workspaceId: actor.workspaceId,
        revision: input.baseRevision + 1,
        draft: input.draft,
        published: previous?.published ?? null,
        currentVersion: previous?.currentVersion ?? 0,
      };
      await tx.saveSite(site);
      return site;
    });
  }
  async postForSource(actor: ActorContext, id: string) {
    parsePublishingInput(z.uuid(), id);
    return this.port.transaction(actor.workspaceId, async tx => {
      const source = await tx.source(id);
      if (!source) throw new PublishingError('NOT_FOUND', '来源文章不存在。');
      const post = await tx.postForSource(id);
      const version = post?.currentVersion ? await tx.version(post.id, post.currentVersion) : null;
      return {
        post,
        sourceRevision: source.revision,
        sourceStatus: source.status,
        sourceTitle: source.title,
        publishedSourceRevision: version?.source?.revision ?? null,
        origin: this.origin,
      };
    });
  }
  async savePostDraft(actor: ActorContext, raw: unknown): Promise<PostRecord> {
    const input = parsePublishingInput(
      z
        .object({ sourceDocumentId: z.uuid(), baseRevision: z.number().int().nonnegative(), metadata: metadataSchema })
        .strict(),
      raw,
    );
    return this.port.transaction(actor.workspaceId, async tx => {
      const source = await tx.source(input.sourceDocumentId);
      if (!source || source.status !== 'active')
        throw new PublishingError('NOT_FOUND', '来源文章不存在或已移入回收站。');
      const previous = await tx.postForSource(input.sourceDocumentId);
      if ((previous?.revision ?? 0) !== input.baseRevision) throw new PublishingError('CONFLICT', '发布资料已变化。');
      if (previous?.slug && previous.slug !== input.metadata.slug)
        throw new PublishingError('CONFLICT', '已发布文章的网址保持固定。');
      const post: PostRecord = {
        id: previous?.id ?? randomUUID(),
        workspaceId: actor.workspaceId,
        sourceDocumentId: input.sourceDocumentId,
        revision: input.baseRevision + 1,
        metadata: input.metadata,
        slug: previous?.slug ?? null,
        status: previous?.status ?? 'unpublished',
        currentVersion: previous?.currentVersion ?? 0,
        publishedAt: previous?.publishedAt ?? null,
        updatedAt: previous?.updatedAt ?? null,
      };
      await tx.savePost(post);
      return post;
    });
  }
  async changeTags(actor: ActorContext, raw: unknown): Promise<PostRecord[]> {
    const input = parsePublishingInput(tagChangeInput, raw);
    return this.port.transaction(actor.workspaceId, async tx => {
      const posts: PostRecord[] = [];
      for (const requested of input.posts) {
        const post = await tx.post(requested.id);
        if (!post || post.workspaceId !== actor.workspaceId) throw new PublishingError('NOT_FOUND', '博客文章不存在。');
        if (post.revision !== requested.baseRevision)
          throw new PublishingError('CONFLICT', '发布资料已变化，请重新读取标签。');
        if (!post.metadata.tags.some(tag => tag.slug === input.slug))
          throw new PublishingError('CONFLICT', '文章标签已变化，请重新读取标签。');
        const tags = new Map<string, PostRecord['metadata']['tags'][number]>();
        for (const tag of post.metadata.tags) {
          const replacement = tag.slug === input.slug || tag.slug === input.replacement?.slug ? input.replacement : tag;
          if (replacement) tags.set(replacement.slug, replacement);
        }
        posts.push({
          ...post,
          revision: post.revision + 1,
          metadata: { ...post.metadata, tags: [...tags.values()] },
        });
      }
      for (const post of posts) await tx.savePost(post);
      return posts;
    });
  }
  async getPreview(actor: ActorContext, id: string): Promise<PreviewRecord> {
    parsePublishingInput(z.uuid(), id);
    return this.port.transaction(actor.workspaceId, async tx => {
      const preview = await tx.preview(id);
      if (!preview || preview.actorId !== actor.userId) throw new PublishingError('NOT_FOUND', '预览不存在。');
      if (preview.committed || Date.parse(preview.expiresAt) <= Date.now())
        throw new PublishingError('CONFLICT', '预览已过期。');
      return preview;
    });
  }
  configured(): string {
    if (!this.origin) throw new PublishingError('NOT_CONFIGURED', '请先配置博客域名。');
    return this.origin;
  }
  async publish(actor: ActorContext, raw: unknown): Promise<PublicationReceipt> {
    const input = parsePublishingInput(publicationInput, raw);
    const origin = this.configured();
    const requestHash = hash({ action: 'publish', ...input });
    return this.port.transaction(actor.workspaceId, async tx => {
      const previous = await tx.operation(actor.userId, input.operationId);
      if (previous) {
        if (previous.requestHash !== requestHash) throw new PublishingError('CONFLICT', '操作标识已被另一份请求使用。');
        return previous.receipt;
      }
      const preview = await tx.preview(input.previewId);
      if (!preview || preview.actorId !== actor.userId) throw new PublishingError('NOT_FOUND', '预览不存在。');
      if (preview.committed || Date.parse(preview.expiresAt) <= Date.now())
        throw new PublishingError('CONFLICT', '预览已过期，请重新生成。');
      await this.checkResources(tx, preview);
      let receipt: PublicationReceipt;
      const now = new Date().toISOString();
      if (preview.kind === 'post') {
        const post = await tx.post(preview.ownerId);
        if (!post || post.revision !== preview.baseRevision || !post.sourceDocumentId)
          throw new PublishingError('CONFLICT', '文章资料已变化，请重新预览。');
        const source = await tx.source(post.sourceDocumentId);
        if (!source || source.status !== 'active' || source.revision !== preview.source?.revision)
          throw new PublishingError('CONFLICT', '来源文章已变化，请重新预览。');
        for (const dependency of preview.links) {
          const target = await tx.postForSource(dependency.documentId);
          const visible = target?.status === 'published' ? target : null;
          if ((visible?.id ?? null) !== dependency.postId || (visible?.revision ?? null) !== dependency.revision)
            throw new PublishingError('CONFLICT', '引用文章已变化，请重新预览。');
        }
        if (!preview.metadata) throw new PublishingError('CONFLICT', '发布资料缺失。');
        const updated: PostRecord = {
          ...post,
          slug: preview.metadata.slug,
          status: 'published',
          currentVersion: preview.version,
          revision: post.revision + 1,
          publishedAt: post.publishedAt ?? now,
          updatedAt: now,
        };
        await this.saveVersion(tx, preview, now);
        await tx.savePost(updated);
        receipt = {
          ownerId: post.id,
          revision: updated.revision,
          version: updated.currentVersion,
          status: 'published',
          url: `${origin}/blog/${updated.slug}`,
          publishedAt: now,
        };
      } else {
        const site = await tx.site();
        if (
          !site ||
          site.id !== preview.ownerId ||
          site.revision !== preview.baseRevision ||
          !preview.site ||
          !preview.siteDraft
        )
          throw new PublishingError('CONFLICT', '站点资料已变化，请重新预览。');
        await this.saveVersion(tx, preview, now);
        await tx.saveSite({
          ...site,
          revision: site.revision + 1,
          published: preview.site,
          currentVersion: preview.version,
        });
        receipt = {
          ownerId: site.id,
          revision: site.revision + 1,
          version: preview.version,
          status: 'published',
          url: origin,
          publishedAt: now,
        };
      }
      await tx.savePreview({ ...preview, committed: true });
      await tx.releasePreview(preview.id);
      await tx.saveOperation({ actorId: actor.userId, operationId: input.operationId, requestHash, receipt });
      return receipt;
    });
  }
  private async checkResources(tx: PublishingTransaction, preview: PreviewRecord): Promise<void> {
    for (const resource of preview.resources) {
      const asset = await tx.asset(resource.assetId);
      if (
        !asset ||
        asset.status !== 'active' ||
        asset.size !== resource.size ||
        asset.filename !== resource.filename ||
        asset.mimeType !== resource.mimeType
      )
        throw new PublishingError('CONFLICT', '引用资源已不可用，请重新预览。');
    }
  }
  private async saveVersion(tx: PublishingTransaction, preview: PreviewRecord, now: string): Promise<void> {
    const id = randomUUID();
    const coverBinding = preview.resources.find(
      resource => resource.assetId === preview.metadata?.coverAssetId && resource.role === 'cover' && resource.key,
    );
    const cover = coverBinding ? `/media/${preview.ownerId}/${preview.version}/${coverBinding.key}` : null;
    await tx.saveVersion({
      id,
      workspaceId: preview.workspaceId,
      ownerId: preview.ownerId,
      kind: preview.kind,
      number: preview.version,
      source: preview.source,
      metadata: preview.metadata,
      site: preview.site,
      projection: preview.projection,
      cover,
      createdAt: now,
    });
    await tx.retain({ versionId: id }, preview.resources);
  }
  async withdraw(actor: ActorContext, id: string, raw: unknown): Promise<PublicationReceipt> {
    parsePublishingInput(z.uuid(), id);
    const input = parsePublishingInput(withdrawalInput, raw);
    const requestHash = hash({ action: 'withdraw', id, ...input });
    return this.port.transaction(actor.workspaceId, async tx => {
      const previous = await tx.operation(actor.userId, input.operationId);
      if (previous) {
        if (previous.requestHash !== requestHash) throw new PublishingError('CONFLICT', '操作标识已被使用。');
        return previous.receipt;
      }
      const post = await tx.post(id);
      if (!post) throw new PublishingError('NOT_FOUND', '博客文章不存在。');
      if (post.revision !== input.baseRevision || post.status !== 'published')
        throw new PublishingError('CONFLICT', '文章状态已变化。');
      const revision = post.revision + 1;
      await tx.savePost({ ...post, revision, status: 'withdrawn' });
      const receipt: PublicationReceipt = {
        ownerId: id,
        revision,
        version: post.currentVersion,
        status: 'withdrawn',
        url: null,
        publishedAt: null,
      };
      await tx.saveOperation({ actorId: actor.userId, operationId: input.operationId, requestHash, receipt });
      return receipt;
    });
  }
}
