import { randomUUID } from 'node:crypto';
import type { BlogPage, BlogPost, BlogPostSummary, BlogTag } from '@dontskb/blog-content';
import { and, asc, desc, eq, ilike, lte, or, sql } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import {
  assets,
  blogAssetReferences,
  blogOperations,
  blogPostSearch,
  blogPosts,
  blogPreviews,
  blogSites,
  blogVersions,
} from '../../../db/schema';
import { publicationAsset } from '../../assets/public/publication';
import { publicationDocument } from '../../knowledge/public/transactions';
import type { PublishingPort, PublishingTransaction } from '../application/publishing-port';
import { type PostRecord, PublishingError, type VersionRecord } from '../domain/blog';

type Transaction = Parameters<Parameters<DatabaseClient['transaction']>[0]>[0];
function toPost(record: PostRecord, version: VersionRecord): BlogPost {
  if (!version.metadata || !record.slug || !record.publishedAt || !record.updatedAt)
    throw new PublishingError('UNAVAILABLE', '公开版本不完整。');
  const metadata = version.metadata;
  return {
    id: record.id,
    slug: record.slug,
    title: metadata.title,
    summary: metadata.summary,
    tags: metadata.tags,
    pinned: metadata.pinned,
    cover: version.cover,
    publishedAt: record.publishedAt,
    updatedAt: record.updatedAt,
    readingMinutes: version.projection.readingMinutes,
    html: version.projection.html,
    headings: version.projection.headings,
    rendererVersion: version.projection.rendererVersion,
  };
}
function summary(post: BlogPost): BlogPostSummary {
  const { html: _html, headings: _headings, rendererVersion: _renderer, ...value } = post;
  return value;
}
function transactionPort(tx: Transaction, workspaceId: string): PublishingTransaction {
  const getPost = async (id: string) => {
    const [row] = await tx
      .select()
      .from(blogPosts)
      .where(and(eq(blogPosts.workspaceId, workspaceId), eq(blogPosts.id, id)))
      .limit(1);
    return row ? { ...row.payload, sourceDocumentId: row.sourceDocumentId } : null;
  };
  return {
    async site() {
      const [row] = await tx.select().from(blogSites).where(eq(blogSites.workspaceId, workspaceId)).limit(1);
      return row?.payload ?? null;
    },
    async saveSite(site) {
      await tx
        .insert(blogSites)
        .values({ id: site.id, workspaceId, payload: site })
        .onConflictDoUpdate({ target: blogSites.id, set: { payload: site } });
    },
    source: id => publicationDocument(tx, workspaceId, id),
    post: getPost,
    async postForSource(id) {
      const [row] = await tx
        .select()
        .from(blogPosts)
        .where(and(eq(blogPosts.workspaceId, workspaceId), eq(blogPosts.sourceDocumentId, id)))
        .limit(1);
      return row ? { ...row.payload, sourceDocumentId: row.sourceDocumentId } : null;
    },
    async savePost(post) {
      const value = {
        workspaceId,
        sourceDocumentId: post.sourceDocumentId,
        slug: post.slug,
        status: post.status,
        currentVersion: post.currentVersion,
        payload: post,
      };
      await tx
        .insert(blogPosts)
        .values({ id: post.id, sourceIdentity: post.sourceDocumentId ?? post.id, ...value })
        .onConflictDoUpdate({ target: blogPosts.id, set: value });
      if (post.status !== 'published') await tx.delete(blogPostSearch).where(eq(blogPostSearch.postId, post.id));
    },
    asset: id => publicationAsset(tx, workspaceId, id),
    async preview(id) {
      const [row] = await tx
        .select()
        .from(blogPreviews)
        .where(and(eq(blogPreviews.workspaceId, workspaceId), eq(blogPreviews.id, id)))
        .limit(1);
      return row?.payload ?? null;
    },
    async savePreview(preview) {
      await tx
        .insert(blogPreviews)
        .values({
          id: preview.id,
          workspaceId,
          actorId: preview.actorId,
          postId: preview.kind === 'post' ? preview.ownerId : null,
          siteId: preview.kind === 'site' ? preview.ownerId : null,
          expiresAt: new Date(preview.expiresAt),
          payload: preview,
        })
        .onConflictDoUpdate({ target: blogPreviews.id, set: { payload: preview } });
    },
    async version(ownerId, number) {
      const [row] = await tx
        .select()
        .from(blogVersions)
        .where(
          and(
            eq(blogVersions.workspaceId, workspaceId),
            eq(blogVersions.ownerId, ownerId),
            eq(blogVersions.number, number),
          ),
        )
        .limit(1);
      return row?.payload ?? null;
    },
    async saveVersion(version) {
      await tx.insert(blogVersions).values({
        id: version.id,
        workspaceId,
        ownerId: version.ownerId,
        postId: version.kind === 'post' ? version.ownerId : null,
        siteId: version.kind === 'site' ? version.ownerId : null,
        number: version.number,
        payload: version,
      });
      if (version.metadata) {
        const value = {
          versionId: version.id,
          title: version.metadata.title,
          summary: version.metadata.summary,
          body: version.projection.text,
        };
        await tx
          .insert(blogPostSearch)
          .values({ postId: version.ownerId, ...value })
          .onConflictDoUpdate({ target: blogPostSearch.postId, set: value });
      }
    },
    async retain(owner, resources) {
      if (!resources.length) return;
      await tx.insert(blogAssetReferences).values(
        resources.map(resource => ({
          id: randomUUID(),
          workspaceId,
          assetId: resource.assetId,
          previewId: owner.previewId ?? null,
          versionId: owner.versionId ?? null,
          resourceKey: resource.key,
          role: resource.role,
          metadata: resource,
        })),
      );
    },
    async releasePreview(id) {
      await tx
        .delete(blogAssetReferences)
        .where(and(eq(blogAssetReferences.workspaceId, workspaceId), eq(blogAssetReferences.previewId, id)));
    },
    async operation(actorId, operationId) {
      const [row] = await tx
        .select()
        .from(blogOperations)
        .where(
          and(
            eq(blogOperations.workspaceId, workspaceId),
            eq(blogOperations.actorId, actorId),
            eq(blogOperations.operationId, operationId),
          ),
        )
        .limit(1);
      return row ? { actorId, operationId, requestHash: row.requestHash, receipt: row.receipt } : null;
    },
    async saveOperation(operation) {
      await tx.insert(blogOperations).values({ workspaceId, ...operation });
    },
  };
}

export class DrizzlePublishingStore implements PublishingPort {
  constructor(readonly db: DatabaseClient) {}
  async transaction<T>(workspaceId: string, work: (tx: PublishingTransaction) => Promise<T>): Promise<T> {
    try {
      return await this.db.transaction(async tx => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${workspaceId}, 0))`);
        return work(transactionPort(tx, workspaceId));
      });
    } catch (error) {
      if (error instanceof PublishingError) throw error;
      const cause = error && typeof error === 'object' && 'cause' in error ? error.cause : error;
      if (cause && typeof cause === 'object' && 'code' in cause && cause.code === '23505')
        throw new PublishingError('CONFLICT', '该网址或来源已被另一篇博客文章使用。');
      throw new PublishingError('UNAVAILABLE', '发布服务暂时不可用。');
    }
  }
  async managementPosts(workspaceId: string): Promise<PostRecord[]> {
    const rows = await this.db
      .select()
      .from(blogPosts)
      .where(eq(blogPosts.workspaceId, workspaceId))
      .orderBy(asc(blogPosts.id))
      .limit(1000);
    return rows.map(row => ({ ...row.payload, sourceDocumentId: row.sourceDocumentId }));
  }
  async publicSite() {
    const [row] = await this.db
      .select({ payload: blogSites.payload })
      .from(blogSites)
      .where(eq(blogSites.publicSlot, 'primary'))
      .limit(1);
    return row?.payload.published ?? null;
  }
  async publicPosts(input: { page: number; query?: string; tag?: string }): Promise<BlogPage> {
    const conditions = [eq(blogPosts.status, 'published'), eq(blogVersions.number, blogPosts.currentVersion)];
    if (input.query) {
      const pattern = `%${input.query.replace(/[\\%_]/g, value => `\\${value}`)}%`;
      conditions.push(
        or(
          ilike(blogPostSearch.title, pattern),
          ilike(blogPostSearch.summary, pattern),
          ilike(blogPostSearch.body, pattern),
        )!,
      );
    }
    if (input.tag)
      conditions.push(
        sql`EXISTS (SELECT 1 FROM jsonb_array_elements(${blogVersions.payload}->'metadata'->'tags') AS tag WHERE tag->>'slug' = ${input.tag})`,
      );
    const where = and(...conditions);
    const from = () =>
      this.db
        .select({ post: blogPosts.payload, sourceId: blogPosts.sourceDocumentId, version: blogVersions.payload })
        .from(blogPosts)
        .innerJoin(blogPostSearch, eq(blogPostSearch.postId, blogPosts.id))
        .innerJoin(blogVersions, eq(blogVersions.id, blogPostSearch.versionId));
    const rows = await from()
      .where(where)
      .orderBy(
        desc(sql`(${blogVersions.payload}->'metadata'->>'pinned')::boolean`),
        desc(sql`${blogPosts.payload}->>'publishedAt'`),
        asc(blogPosts.id),
      )
      .limit(20)
      .offset((input.page - 1) * 20);
    const [count] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(blogPosts)
      .innerJoin(blogPostSearch, eq(blogPostSearch.postId, blogPosts.id))
      .innerJoin(blogVersions, eq(blogVersions.id, blogPostSearch.versionId))
      .where(where);
    return {
      items: rows.map(row => summary(toPost({ ...row.post, sourceDocumentId: row.sourceId }, row.version))),
      page: input.page,
      total: count?.count ?? 0,
    };
  }
  async publicPost(slug: string): Promise<BlogPost | null> {
    const [row] = await this.db
      .select({ post: blogPosts.payload, version: blogVersions.payload })
      .from(blogPosts)
      .innerJoin(
        blogVersions,
        and(eq(blogVersions.ownerId, blogPosts.id), eq(blogVersions.number, blogPosts.currentVersion)),
      )
      .where(and(eq(blogPosts.slug, slug), eq(blogPosts.status, 'published')))
      .limit(1);
    return row ? toPost(row.post, row.version) : null;
  }
  async publicTags(): Promise<(BlogTag & { count: number })[]> {
    const result = await this.db.execute<{ name: string; slug: string; count: number }>(
      sql`SELECT min(tag->>'name') AS name, tag->>'slug' AS slug, count(*)::int AS count FROM blog_posts AS p JOIN blog_post_versions AS v ON v.owner_id = p.id AND v.number = p.current_version CROSS JOIN LATERAL jsonb_array_elements(v.payload->'metadata'->'tags') AS tag WHERE p.status = 'published' GROUP BY tag->>'slug' ORDER BY slug`,
    );
    return result.rows;
  }
  async publicMedia(ownerId: string, version: number, key: string) {
    const visible = sql`(EXISTS (SELECT 1 FROM blog_posts AS p WHERE p.id = ${blogVersions.ownerId} AND p.current_version = ${blogVersions.number} AND p.status = 'published') OR EXISTS (SELECT 1 FROM blog_sites AS s WHERE s.id = ${blogVersions.ownerId} AND (s.payload->>'currentVersion')::int = ${blogVersions.number} AND s.payload->'published' <> 'null'::jsonb))`;
    const [row] = await this.db
      .select({
        assetId: assets.id,
        workspaceId: assets.workspaceId,
        filename: assets.filename,
        mimeType: assets.mimeType,
        size: assets.size,
        role: blogAssetReferences.role,
      })
      .from(blogAssetReferences)
      .innerJoin(blogVersions, eq(blogVersions.id, blogAssetReferences.versionId))
      .innerJoin(
        assets,
        and(eq(assets.id, blogAssetReferences.assetId), eq(assets.workspaceId, blogAssetReferences.workspaceId)),
      )
      .where(
        and(
          eq(blogVersions.ownerId, ownerId),
          eq(blogVersions.number, version),
          eq(blogAssetReferences.resourceKey, key),
          eq(assets.status, 'active'),
          visible,
        ),
      )
      .limit(1);
    return row
      ? {
          assetId: row.assetId,
          workspaceId: row.workspaceId,
          filename: row.filename,
          mimeType: row.mimeType,
          size: row.size,
          download: row.role === 'download',
          avatar: row.role === 'avatar',
        }
      : null;
  }
  async expirePreviews(now: Date): Promise<number> {
    const candidates = await this.db
      .select({ id: blogPreviews.id, workspaceId: blogPreviews.workspaceId })
      .from(blogPreviews)
      .where(lte(blogPreviews.expiresAt, now))
      .limit(100);
    let deleted = 0;
    for (const candidate of candidates)
      deleted += await this.db.transaction(async tx => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${candidate.workspaceId}, 0))`);
        const rows = await tx
          .delete(blogPreviews)
          .where(
            and(
              eq(blogPreviews.id, candidate.id),
              eq(blogPreviews.workspaceId, candidate.workspaceId),
              lte(blogPreviews.expiresAt, now),
            ),
          )
          .returning({ id: blogPreviews.id });
        return rows.length;
      });
    return deleted;
  }
}
