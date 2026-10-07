import { randomUUID } from 'node:crypto';
import type { BlogPage, BlogPost, BlogTag } from '@dontskb/blog-content';
import { and, asc, desc, eq, gt, ilike, lte, or, sql } from 'drizzle-orm';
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
import type {
  ManagementQuery,
  PublishingPort,
  PublishingTransaction,
  SitemapRange,
} from '../application/publishing-port';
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
  async managementPosts(workspaceId: string, input: ManagementQuery = {}) {
    const conditions = [eq(blogPosts.workspaceId, workspaceId)];
    if (input.status) conditions.push(eq(blogPosts.status, input.status));
    if (input.tag)
      conditions.push(
        sql`EXISTS (SELECT 1 FROM jsonb_array_elements(${blogPosts.payload}->'metadata'->'tags') t WHERE t->>'slug' = ${input.tag})`,
      );
    if (input.q) {
      const pattern = `%${input.q.replace(/[\\%_]/g, value => `\\${value}`)}%`;
      conditions.push(
        sql`(${blogPosts.payload}->'metadata'->>'title' ILIKE ${pattern} OR EXISTS (SELECT 1 FROM jsonb_array_elements(${blogPosts.payload}->'metadata'->'tags') t WHERE t->>'name' ILIKE ${pattern}))`,
      );
    }
    return this.db.transaction(
      async tx => {
        const [count] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(blogPosts)
          .where(and(...conditions));
        const size = Math.min(input.limit ?? 50, 1000);
        const rows = await tx
          .select()
          .from(blogPosts)
          .where(and(...conditions, ...(input.cursor ? [gt(blogPosts.id, input.cursor)] : [])))
          .orderBy(asc(blogPosts.id))
          .limit(size + 1);
        const items = rows.slice(0, size).map(row => ({ ...row.payload, sourceDocumentId: row.sourceDocumentId }));
        return { items, total: count?.count ?? 0, nextCursor: rows.length > size ? items.at(-1)!.id : null };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }
  async managementTags(workspaceId: string, input: { cursor?: string | undefined; q?: string | undefined } = {}) {
    const pattern = `%${(input.q ?? '').replace(/[\\%_]/g, value => `\\${value}`)}%`;
    const result = await this.db.execute<{
      items: { name: string; slug: string; names: string[]; count: number }[];
      total: number;
    }>(sql`
      WITH tags AS (SELECT min(t->>'name') AS name, t->>'slug' AS slug, array_agg(DISTINCT t->>'name') AS names, count(*)::int AS count
        FROM blog_posts p CROSS JOIN LATERAL jsonb_array_elements(p.payload->'metadata'->'tags') t
        WHERE p.workspace_id = ${workspaceId} GROUP BY t->>'slug'),
      filtered AS (SELECT * FROM tags WHERE slug ILIKE ${pattern} OR EXISTS (SELECT 1 FROM unnest(names) n WHERE n ILIKE ${pattern})),
      page AS (SELECT * FROM filtered WHERE (${input.cursor ?? null}::text IS NULL OR slug > ${input.cursor ?? null}) ORDER BY slug LIMIT 51)
      SELECT coalesce((SELECT jsonb_agg(page ORDER BY slug) FROM page), '[]'::jsonb) AS items, (SELECT count(*)::int FROM filtered) AS total`);
    const rows = result.rows[0]?.items ?? [];
    return {
      items: rows.slice(0, 50),
      total: result.rows[0]?.total ?? 0,
      nextCursor: rows.length > 50 ? rows[49]!.slug : null,
    };
  }
  async sitemapRanges() {
    const result = await this.db.execute<{ boundary: string }>(sql`
      WITH ordered AS (SELECT id, row_number() OVER (ORDER BY id) AS n FROM blog_posts WHERE status = 'published')
      SELECT id AS boundary FROM ordered WHERE n % 1000 = 0 ORDER BY id LIMIT 50000`);
    if (result.rows.length >= 50000) throw new PublishingError('UNAVAILABLE', '站点地图索引超过协议容量。');
    const boundaries = result.rows.map(row => row.boundary);
    return [null, ...boundaries].map((lower, index) => ({ lower, upper: boundaries[index] ?? null }));
  }
  async sitemapEntries(range: SitemapRange) {
    return this.db.transaction(
      async tx => {
        const rows = await tx
          .select({ slug: blogPosts.slug, updatedAt: sql<string>`${blogPosts.payload}->>'updatedAt'` })
          .from(blogPosts)
          .where(
            and(
              eq(blogPosts.status, 'published'),
              ...(range.lower ? [gt(blogPosts.id, range.lower)] : []),
              ...(range.upper ? [lte(blogPosts.id, range.upper)] : []),
            ),
          )
          .orderBy(asc(blogPosts.id))
          .limit(1001);
        if (rows.length > 1000) throw new PublishingError('UNAVAILABLE', '站点地图分片已变化，请重新读取索引。');
        return rows.map(row => ({ slug: row.slug!, updatedAt: row.updatedAt }));
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }
  async publicSite() {
    const [row] = await this.db
      .select({ payload: blogSites.payload })
      .from(blogSites)
      .where(eq(blogSites.publicSlot, 'primary'))
      .limit(1);
    return row?.payload.published ?? null;
  }
  async publicPosts(input: {
    page: number;
    query?: string;
    tag?: string;
    chronological?: boolean;
    limit?: number;
  }): Promise<BlogPage> {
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
        .select({
          id: blogPosts.id,
          slug: blogPosts.slug,
          title: sql<string>`${blogVersions.payload}->'metadata'->>'title'`,
          summary: sql<string>`${blogVersions.payload}->'metadata'->>'summary'`,
          tags: sql<BlogTag[]>`${blogVersions.payload}->'metadata'->'tags'`,
          pinned: sql<boolean>`(${blogVersions.payload}->'metadata'->>'pinned')::boolean`,
          cover: sql<string | null>`${blogVersions.payload}->>'cover'`,
          publishedAt: sql<string>`${blogPosts.payload}->>'publishedAt'`,
          updatedAt: sql<string>`${blogPosts.payload}->>'updatedAt'`,
          readingMinutes: sql<number>`(${blogVersions.payload}->'projection'->>'readingMinutes')::int`,
        })
        .from(blogPosts)
        .innerJoin(blogPostSearch, eq(blogPostSearch.postId, blogPosts.id))
        .innerJoin(blogVersions, eq(blogVersions.id, blogPostSearch.versionId));
    const rows = await from()
      .where(where)
      .orderBy(
        ...(input.chronological ? [] : [desc(sql`(${blogVersions.payload}->'metadata'->>'pinned')::boolean`)]),
        desc(sql`${blogPosts.payload}->>'publishedAt'`),
        asc(blogPosts.id),
      )
      .limit(input.limit ?? 20)
      .offset((input.page - 1) * (input.limit ?? 20));
    const [count] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(blogPosts)
      .innerJoin(blogPostSearch, eq(blogPostSearch.postId, blogPosts.id))
      .innerJoin(blogVersions, eq(blogVersions.id, blogPostSearch.versionId))
      .where(where);
    return {
      items: rows.map(row => ({ ...row, slug: row.slug! })),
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
