import { createEmptyDocument, type SearchBlock } from '@dontskb/editor';
import type { ActorContext, DocumentId, WorkspaceId } from '@dontskb/shared';
import { sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';

import { createDatabaseClient } from '../../../../../src/db/client';
import { workspaces } from '../../../../../src/db/schema';
import { SearchService } from '../../../../../src/modules/search/application/search-service';
import { Document } from '../../../../../src/modules/knowledge/domain/document';
import { DrizzleDocumentWriteAdapter } from '../../../../../src/modules/knowledge/infrastructure/drizzle-document-write-adapter';
import { DrizzleTagRepository } from '../../../../../src/modules/knowledge/infrastructure/drizzle-tag-repository';
import { PostgresSearchAdapter } from '../../../../../src/modules/search/infrastructure/postgres-search-adapter';

const databaseUrl = process.env.DATABASE_URL;

if (databaseUrl === undefined) {
  throw new Error('DATABASE_URL is required for PostgreSQL integration tests.');
}

const client = createDatabaseClient(databaseUrl);
const writer = new DrizzleDocumentWriteAdapter(client.db);
const tags = new DrizzleTagRepository(client.db);
const service = new SearchService(new PostgresSearchAdapter(client.db));

afterAll(async () => {
  await client.close();
});

async function seedWorkspace(workspaceId: WorkspaceId, name: string): Promise<void> {
  const now = new Date('2026-09-05T03:00:00.000Z');
  await client.db.insert(workspaces).values({ id: workspaceId, name, createdAt: now, updatedAt: now });
}

async function seedDocument(input: {
  id?: DocumentId;
  workspaceId: WorkspaceId;
  title: string;
  updatedAt: Date;
  blocks?: readonly SearchBlock[];
  status?: 'active' | 'trashed';
}): Promise<DocumentId> {
  const id = input.id ?? randomUUID() as DocumentId;
  const created = Document.create({
    id,
    workspaceId: input.workspaceId,
    title: input.title,
    content: createEmptyDocument(`canonical-${id}`),
    now: input.updatedAt,
  });
  const document = input.status === 'trashed'
    ? Document.hydrate({ ...created.snapshot(), status: 'trashed' })
    : created;
  await writer.persist({
    document,
    expectedRevision: null,
    links: [],
    searchBlocks: input.blocks ?? [],
  });
  return id;
}

describe('PostgresSearchAdapter', () => {
  it('extracts each Tiptap text node exactly once for migration backfill', async () => {
    const tiptapDocument = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'paragraph-1' },
          content: [{ type: 'text', text: 'First paragraph' }],
        },
        {
          type: 'bulletList',
          attrs: { blockId: 'list-1' },
          content: [{
            type: 'listItem',
            attrs: { blockId: 'item-1' },
            content: [{
              type: 'paragraph',
              attrs: { blockId: 'paragraph-2' },
              content: [{ type: 'text', text: 'Nested list item' }],
            }],
          }],
        },
      ],
    };
    await client.db.transaction(async (transaction) => {
      // Shadow application tables on this transaction only; never rerun DDL over live tables.
      await transaction.execute(sql`create temporary table documents (like public.documents including defaults) on commit drop`);
      await transaction.execute(sql`create temporary table document_search (like public.document_search including defaults including generated) on commit drop`);
      await transaction.execute(sql`
        insert into documents (id, workspace_id, title, content, status, revision, created_at, updated_at)
        values (${randomUUID()}::uuid, ${randomUUID()}::uuid, 'Legacy content', ${JSON.stringify(tiptapDocument)}::jsonb, 'active', 1, now(), now())
      `);
      const migration = readFileSync(new URL('../../../../../src/db/migrations/0005_document_search.sql', import.meta.url), 'utf8');
      const backfill = migration.split('--> statement-breakpoint').find(statement => /^\s*INSERT INTO "document_search"/.test(statement));
      if (backfill === undefined) throw new Error('Search migration is missing its backfill statement.');
      await transaction.execute(sql.raw(backfill));
      const result = await transaction.execute<{ body_text: string }>(sql`select body_text from document_search`);
      expect(result.rows).toEqual([{ body_text: 'First paragraph\nNested list item' }]);
    });
  });

  it('ranks title, tag, and body bands and paginates without duplicates or workspace leaks', async () => {
    const workspaceId = randomUUID() as WorkspaceId;
    const otherWorkspaceId = randomUUID() as WorkspaceId;
    const actor = { userId: 'search-user' as never, workspaceId } satisfies ActorContext;
    await seedWorkspace(workspaceId, 'Search workspace');
    await seedWorkspace(otherWorkspaceId, 'Other search workspace');

    const titleExactId = await seedDocument({
      workspaceId,
      title: 'Architecture',
      updatedAt: new Date('2026-09-05T03:01:00.000Z'),
    });
    const titlePrefixId = await seedDocument({
      workspaceId,
      title: 'Architecture notes',
      updatedAt: new Date('2026-09-05T03:02:00.000Z'),
    });
    const titleSubstringId = await seedDocument({
      workspaceId,
      title: 'System architecture decisions',
      updatedAt: new Date('2026-09-05T03:03:00.000Z'),
    });

    const randomLow = randomUUID();
    const randomHigh = randomUUID();
    const tagLowId = `0${randomLow.slice(1)}` as DocumentId;
    const tagHighId = `f${randomHigh.slice(1)}` as DocumentId;
    const tagUpdatedAt = new Date('2026-09-05T03:04:00.000Z');
    await seedDocument({ id: tagHighId, workspaceId, title: 'Tagged high', updatedAt: tagUpdatedAt });
    await seedDocument({ id: tagLowId, workspaceId, title: 'Tagged low', updatedAt: tagUpdatedAt });
    for (const documentId of [tagHighId, tagLowId]) {
      await tags.replaceDocumentTags({
        workspaceId,
        documentId,
        tags: [{ name: 'Architecture', normalizedName: 'architecture' }],
      });
    }

    const bodyId = await seedDocument({
      workspaceId,
      title: 'English body',
      updatedAt: new Date('2026-09-05T03:05:00.000Z'),
      blocks: [
        { blockId: 'body-introduction', text: 'Unrelated introduction' },
        { blockId: 'body-match', text: 'Architecture patterns live in this block.' },
      ],
    });
    const trashedId = await seedDocument({
      workspaceId,
      title: 'Architecture',
      updatedAt: new Date('2026-09-05T03:06:00.000Z'),
      status: 'trashed',
    });
    const otherWorkspaceDocumentId = await seedDocument({
      workspaceId: otherWorkspaceId,
      title: 'Architecture',
      updatedAt: new Date('2026-09-05T03:07:00.000Z'),
    });

    const first = await service.search(actor, { query: ' ARCHITECTURE ', limit: 2 });
    expect(first.items.map((item) => item.documentId)).toEqual([titleExactId, titlePrefixId]);
    expect(first.items.map((item) => item.matchedBy)).toEqual(['title', 'title']);
    expect(first.nextCursor).not.toBeNull();
    if (first.nextCursor === null) {
      throw new Error('Expected a cursor after the first ranked page.');
    }

    const second = await service.search(actor, {
      query: 'architecture',
      limit: 2,
      cursor: first.nextCursor,
    });
    expect(second.items.map((item) => item.documentId)).toEqual([titleSubstringId, tagLowId]);
    expect(second.items.map((item) => item.matchedBy)).toEqual(['title', 'tag']);
    expect(second.nextCursor).not.toBeNull();
    if (second.nextCursor === null) {
      throw new Error('Expected a cursor after the second ranked page.');
    }

    const third = await service.search(actor, {
      query: 'architecture',
      limit: 2,
      cursor: second.nextCursor,
    });
    expect(third.items.map((item) => item.documentId)).toEqual([tagHighId, bodyId]);
    expect(third.items.map((item) => item.matchedBy)).toEqual(['tag', 'body']);
    expect(third.items[1]).toMatchObject({
      sourceBlockId: 'body-match',
      snippet: 'Architecture patterns live in this block.',
    });
    expect(third.nextCursor).toBeNull();

    const allIds = [...first.items, ...second.items, ...third.items].map((item) => item.documentId);
    expect(new Set(allIds).size).toBe(allIds.length);
    expect(allIds).not.toContain(trashedId);
    expect(allIds).not.toContain(otherWorkspaceDocumentId);
  });

  it('finds a Chinese body substring and returns the first matching block', async () => {
    const workspaceId = randomUUID() as WorkspaceId;
    const actor = { userId: 'chinese-search-user' as never, workspaceId } satisfies ActorContext;
    await seedWorkspace(workspaceId, 'Chinese search workspace');
    const matchingDocumentId = await seedDocument({
      workspaceId,
      title: '中文正文',
      updatedAt: new Date('2026-09-05T03:10:00.000Z'),
      blocks: [
        { blockId: 'before-match', text: '前言' },
        { blockId: 'first-match', text: '这是一个可以长期维护的知识库。' },
        { blockId: 'second-match', text: '知识库也在这里出现。' },
      ],
    });

    await expect(service.search(actor, { query: ' 知识库 ' })).resolves.toMatchObject({
      items: [{
        documentId: matchingDocumentId,
        matchedBy: 'body',
        sourceBlockId: 'first-match',
        snippet: '这是一个可以长期维护的知识库。',
      }],
      nextCursor: null,
    });
  });

  it('chooses the FTS block instead of an earlier block with substring lookalikes', async () => {
    const workspaceId = randomUUID() as WorkspaceId;
    const actor = { userId: 'fts-block-user' as never, workspaceId } satisfies ActorContext;
    await seedWorkspace(workspaceId, 'FTS block workspace');
    const documentId = await seedDocument({
      workspaceId,
      title: 'Lexeme matching',
      updatedAt: new Date('2026-09-05T03:11:00.000Z'),
      blocks: [
        { blockId: 'substring-lookalikes', text: 'Education dogma seabird shellfish.' },
        { blockId: 'fts-block', text: 'A cat met a dog near a bird and a fish.' },
      ],
    });

    await expect(service.search(actor, { query: 'cat dog bird fish' })).resolves.toMatchObject({
      items: [{
        documentId,
        matchedBy: 'body',
        sourceBlockId: 'fts-block',
        snippet: 'A cat met a dog near a bird and a fish.',
      }],
      nextCursor: null,
    });
  });

  it('chooses and centers the block responsible for a fuzzy-only typo match', async () => {
    const workspaceId = randomUUID() as WorkspaceId;
    const actor = { userId: 'fuzzy-block-user' as never, workspaceId } satisfies ActorContext;
    await seedWorkspace(workspaceId, 'Fuzzy block workspace');
    const matchingText = `${'x'.repeat(220)}architecture${'y'.repeat(80)}`;
    const documentId = await seedDocument({
      workspaceId,
      title: 'Typo matching',
      updatedAt: new Date('2026-09-05T03:12:00.000Z'),
      blocks: [
        { blockId: 'unrelated', text: 'Release planning notes.' },
        { blockId: 'fuzzy-block', text: matchingText },
      ],
    });

    const page = await service.search(actor, { query: 'archtecture' });

    expect(page).toMatchObject({
      items: [{
        documentId,
        matchedBy: 'body',
        sourceBlockId: 'fuzzy-block',
        snippet: expect.stringContaining('architecture'),
      }],
      nextCursor: null,
    });
    expect([...(page.items[0]?.snippet ?? '')]).toHaveLength(180);
  });

  it('uses PostgreSQL word-similarity extent semantics for a low whole-word similarity match', async () => {
    const workspaceId = randomUUID() as WorkspaceId;
    const actor = { userId: 'extent-match-user' as never, workspaceId } satisfies ActorContext;
    await seedWorkspace(workspaceId, 'Extent matching workspace');
    const matchingText = `${'😀'.repeat(220)} arxchitecture ${'x'.repeat(80)}`;
    const documentId = await seedDocument({
      workspaceId,
      title: 'Continuous extent matching',
      updatedAt: new Date('2026-09-05T03:13:00.000Z'),
      blocks: [{ blockId: 'continuous-extent-block', text: matchingText }],
    });

    const page = await service.search(actor, { query: 'arch' });

    expect(page).toMatchObject({
      items: [{
        documentId,
        matchedBy: 'body',
        sourceBlockId: 'continuous-extent-block',
        snippet: expect.stringContaining('arxchitecture'),
      }],
      nextCursor: null,
    });
    expect([...(page.items[0]?.snippet ?? '')]).toHaveLength(180);
  });

  it('returns the earliest valid block even when a later block is an exact substring match', async () => {
    const workspaceId = randomUUID() as WorkspaceId;
    const actor = { userId: 'ordered-block-user' as never, workspaceId } satisfies ActorContext;
    await seedWorkspace(workspaceId, 'Ordered block workspace');
    const documentId = await seedDocument({
      workspaceId,
      title: 'Serialized block ordering',
      updatedAt: new Date('2026-09-05T03:14:00.000Z'),
      blocks: [
        { blockId: 'first-fts-block', text: 'Architecture uses durable indexing patterns.' },
        { blockId: 'later-exact-block', text: 'Architecture patterns' },
      ],
    });

    await expect(service.search(actor, { query: 'architecture patterns' })).resolves.toMatchObject({
      items: [{
        documentId,
        matchedBy: 'body',
        sourceBlockId: 'first-fts-block',
        snippet: 'Architecture uses durable indexing patterns.',
      }],
      nextCursor: null,
    });
  });
});
