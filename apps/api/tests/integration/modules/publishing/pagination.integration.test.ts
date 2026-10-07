import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, expect, it } from 'vitest';
import { createDatabaseClient } from '../../../../src/db/client';
import { blogPostSearch, blogPosts, blogVersions, workspaces } from '../../../../src/db/schema';
import { PublishingService } from '../../../../src/modules/publishing/application/publishing-service';
import type { PostRecord, VersionRecord } from '../../../../src/modules/publishing/domain/blog';
import { DrizzlePublishingStore } from '../../../../src/modules/publishing/infrastructure/drizzle-publishing-store';
import { requireIntegrationDatabaseUrl } from '../../../support/integration-database';
import { seedWorkspaceOwner } from '../../../support/integration-seeds';

const client = createDatabaseClient(requireIntegrationDatabaseUrl());
afterAll(() => client.close());
it('reaches all 1005 drafts, counts tags and withdraws a searchable last article without its source', async () => {
  const actor = await seedWorkspaceOwner(client.db);
  try {
    const records: PostRecord[] = Array.from({ length: 1005 }, (_, i) => ({
      id: randomUUID(),
      workspaceId: actor.workspaceId,
      sourceDocumentId: null,
      revision: 1,
      metadata: {
        title: `entry ${i}`,
        slug: `entry-${i}`,
        summary: '',
        tags: [{ name: 'Shared', slug: 'shared' }],
        pinned: false,
        coverAssetId: null,
        downloadAssetIds: [],
      },
      slug: `entry-${i}-${actor.workspaceId}`,
      status: 'published' as const,
      currentVersion: 1,
      publishedAt: '2029-10-07T00:00:00Z',
      updatedAt: '2029-10-07T00:00:00Z',
    })).sort((a, b) => a.id.localeCompare(b.id));
    records.at(-1)!.metadata.title = 'last missing source';
    await client.db.insert(blogPosts).values(
      records.map(payload => ({
        id: payload.id,
        workspaceId: actor.workspaceId,
        sourceIdentity: payload.id,
        sourceDocumentId: null,
        slug: payload.slug,
        status: payload.status,
        currentVersion: 1,
        payload,
      })),
    );
    const versions: VersionRecord[] = records.map((post, i) => ({
      id: randomUUID(),
      workspaceId: actor.workspaceId,
      ownerId: post.id,
      kind: 'post',
      number: 1,
      source: null,
      metadata: { ...post.metadata, pinned: i === 1004 },
      site: null,
      cover: null,
      createdAt: post.publishedAt!,
      projection: {
        rendererVersion: 1,
        html: '<p>never transfer whole HTML for a list</p>',
        text: 'body',
        headings: [],
        anchors: {},
        resources: [],
        warnings: [],
        readingMinutes: 1,
      },
    }));
    await client.db.insert(blogVersions).values(
      versions.map(payload => ({
        id: payload.id,
        workspaceId: actor.workspaceId,
        ownerId: payload.ownerId,
        postId: payload.ownerId,
        number: 1,
        payload,
      })),
    );
    await client.db.insert(blogPostSearch).values(
      versions.map(value => ({
        postId: value.ownerId,
        versionId: value.id,
        title: value.metadata!.title,
        summary: '',
        body: 'body',
      })),
    );
    const store = new DrizzlePublishingStore(client.db);
    const ids: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await store.managementPosts(actor.workspaceId, { cursor });
      expect(page.total).toBe(1005);
      ids.push(...page.items.map(post => post.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(ids).toEqual(records.map(post => post.id));
    const ranges = await store.sitemapRanges();
    expect(ranges[0]!.lower).toBeNull();
    expect(ranges.at(-1)!.upper).toBeNull();
    const entries = (await Promise.all(ranges.map(range => store.sitemapEntries(range))))
      .flat()
      .filter(entry => entry.slug.endsWith(actor.workspaceId));
    expect(new Set(entries.map(entry => entry.slug)).size).toBe(1005);
    const archive = await store.publicPosts({ page: 1, chronological: true });
    expect(archive.items).toHaveLength(20);
    expect(archive.items.map(post => post.id)).toEqual(records.slice(0, 20).map(post => post.id));
    expect(archive.items[0]).not.toHaveProperty('html');
    expect((await store.publicPosts({ page: 1, chronological: true, limit: 50 })).items).toHaveLength(50);
    const tags = await store.managementTags(actor.workspaceId, {});
    expect(tags.items[0]).toMatchObject({ slug: 'shared', count: 1005 });
    const page = await store.managementPosts(actor.workspaceId, { q: 'last missing', status: 'published' });
    expect(page.items).toHaveLength(1);
    expect(page.items[0]!.sourceDocumentId).toBeNull();
    const service = new PublishingService(store, 'https://blog.example', 'https://private.example');
    await service.withdraw(actor, page.items[0]!.id, { baseRevision: 1, operationId: randomUUID() });
    expect((await store.managementPosts(actor.workspaceId, { q: 'last missing', status: 'published' })).total).toBe(0);
  } finally {
    await client.db.delete(workspaces).where(eq(workspaces.id, actor.workspaceId));
  }
});

it('retains the complete tag total when removing the only tag on the tail page', async () => {
  const actor = await seedWorkspaceOwner(client.db);
  try {
    const records: PostRecord[] = Array.from({ length: 51 }, (_, i) => ({
      id: randomUUID(),
      workspaceId: actor.workspaceId,
      sourceDocumentId: null,
      revision: 1,
      status: 'unpublished',
      slug: null,
      currentVersion: 0,
      publishedAt: null,
      updatedAt: null,
      metadata: {
        title: `draft ${i}`,
        slug: `draft-${i}`,
        summary: '',
        tags: [{ name: `Tag ${i}`, slug: `tag-${String(i).padStart(3, '0')}` }],
        pinned: false,
        coverAssetId: null,
        downloadAssetIds: [],
      },
    }));
    await client.db.insert(blogPosts).values(
      records.map(payload => ({
        id: payload.id,
        workspaceId: actor.workspaceId,
        sourceIdentity: payload.id,
        sourceDocumentId: null,
        status: payload.status,
        currentVersion: 0,
        payload,
      })),
    );
    const store = new DrizzlePublishingStore(client.db);
    const first = await store.managementTags(actor.workspaceId);
    expect(first.total).toBe(51);
    expect(first.items).toHaveLength(50);
    const tail = await store.managementTags(actor.workspaceId, { cursor: first.nextCursor! });
    expect(tail.items.map(tag => tag.slug)).toEqual(['tag-050']);
    const service = new PublishingService(store, 'https://blog.example', 'https://private.example');
    await service.changeTags(actor, {
      slug: 'tag-050',
      replacement: null,
      posts: [{ id: records[50]!.id, baseRevision: 1 }],
    });
    expect(await store.managementTags(actor.workspaceId, { cursor: first.nextCursor! })).toEqual({
      items: [],
      total: 50,
      nextCursor: null,
    });
  } finally {
    await client.db.delete(workspaces).where(eq(workspaces.id, actor.workspaceId));
  }
});
