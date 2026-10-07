import { randomUUID } from 'node:crypto';
import { createEmptyDocument, type SearchBlock } from '@dontskb/editor';
import type { ActorContext, DocumentId, WorkspaceId } from '@dontskb/shared';
import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { createDatabaseClient } from '../../../../../src/db/client';
import { captures, documents, workspaces } from '../../../../../src/db/schema';
import { CaptureService } from '../../../../../src/modules/captures/application/capture-service';
import { DrizzleCaptureRepository } from '../../../../../src/modules/captures/infrastructure/drizzle-capture-repository';
import { Document } from '../../../../../src/modules/knowledge/domain/document';
import { DrizzleDocumentWriteAdapter } from '../../../../../src/modules/knowledge/infrastructure/drizzle-document-write-adapter';
import { DrizzleTagRepository } from '../../../../../src/modules/knowledge/infrastructure/drizzle-tag-repository';
import { SearchService } from '../../../../../src/modules/search/application/search-service';
import { backfillCaptureSourceHostnames } from '../../../../../src/modules/search/infrastructure/capture-source-hostname-projection';
import { PostgresSearchAdapter } from '../../../../../src/modules/search/infrastructure/postgres-search-adapter';
import { requireIntegrationDatabaseUrl } from '../../../../support/integration-database';
import { seedWorkspaceOwner } from '../../../../support/integration-seeds';

const databaseUrl = requireIntegrationDatabaseUrl();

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
  const id = input.id ?? (randomUUID() as DocumentId);
  const created = Document.create({
    id,
    workspaceId: input.workspaceId,
    title: input.title,
    content: input.blocks?.length
      ? {
          type: 'doc',
          content: input.blocks.map(({ blockId, text }) => ({
            type: 'paragraph',
            attrs: { blockId },
            content: [{ type: 'text', text }],
          })),
        }
      : createEmptyDocument(`canonical-${id}`),
    now: input.updatedAt,
  });
  const document =
    input.status === 'trashed'
      ? Document.hydrate({
          ...created.snapshot(),
          status: 'trashed',
          trashedAt: input.updatedAt,
          trashBatchId: randomUUID(),
        })
      : created;
  await writer.persist({
    document,
    expectedRevision: null,
  });
  return id;
}

describe('PostgresSearchAdapter', () => {
  it('combines exact tags, active page subtrees, and update bounds without workspace leaks', async () => {
    const workspaceId = randomUUID() as WorkspaceId;
    const otherWorkspaceId = randomUUID() as WorkspaceId;
    await seedWorkspace(workspaceId, 'Filtered search');
    await seedWorkspace(otherWorkspaceId, 'Other filtered search');
    const actor = { userId: 'search-user' as never, workspaceId } satisfies ActorContext;
    const now = new Date('2026-09-08T00:00:00.000Z');
    const root = await seedDocument({ workspaceId, title: 'Filter scope', updatedAt: now });
    const child = await seedDocument({ workspaceId, title: 'Filter child', updatedAt: now });
    const outside = await seedDocument({ workspaceId, title: 'Filter outside', updatedAt: now });
    const old = await seedDocument({
      workspaceId,
      title: 'Filter old',
      updatedAt: new Date('2026-08-01T00:00:00.000Z'),
    });
    const foreign = await seedDocument({ workspaceId: otherWorkspaceId, title: 'Filter foreign', updatedAt: now });
    for (const id of [child, old])
      await client.db.update(documents).set({ parentId: root }).where(eq(documents.id, id));
    for (const documentId of [child, old, outside])
      await tags.replaceDocumentTags({ workspaceId, documentId, tags: [{ name: 'API', normalizedName: 'api' }] });
    const filtered = await service.search(actor, {
      query: 'Filter',
      tag: 'api',
      rootDocumentId: root,
      updatedAfter: '2026-09-01T00:00:00.000Z',
    });
    expect(filtered.items.map(item => item.documentId)).toEqual([child]);
    expect((await service.search(actor, { query: 'Filter', rootDocumentId: foreign })).items).toEqual([]);
    await client.db
      .update(documents)
      .set({ status: 'trashed', trashedAt: now, trashBatchId: randomUUID() })
      .where(eq(documents.id, root));
    expect((await service.search(actor, { query: 'Filter', rootDocumentId: root })).items).toEqual([]);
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
    expect(first.items.map(item => item.documentId)).toEqual([titleExactId, titlePrefixId]);
    expect(first.items.map(item => item.matchedBy)).toEqual(['title', 'title']);
    expect(first.nextCursor).not.toBeNull();
    if (first.nextCursor === null) {
      throw new Error('Expected a cursor after the first ranked page.');
    }

    const second = await service.search(actor, {
      query: 'architecture',
      limit: 2,
      cursor: first.nextCursor,
    });
    expect(second.items.map(item => item.documentId)).toEqual([titleSubstringId, tagLowId]);
    expect(second.items.map(item => item.matchedBy)).toEqual(['title', 'tag']);
    expect(second.nextCursor).not.toBeNull();
    if (second.nextCursor === null) {
      throw new Error('Expected a cursor after the second ranked page.');
    }

    const third = await service.search(actor, {
      query: 'architecture',
      limit: 2,
      cursor: second.nextCursor,
    });
    expect(third.items.map(item => item.documentId)).toEqual([tagHighId, bodyId]);
    expect(third.items.map(item => item.matchedBy)).toEqual(['tag', 'body']);
    expect(third.items[1]).toMatchObject({
      sourceBlockId: 'body-match',
      snippet: 'Architecture patterns live in this block.',
    });
    expect(third.nextCursor).toBeNull();

    const allIds = [...first.items, ...second.items, ...third.items].map(item => item.documentId);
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
      items: [
        {
          documentId: matchingDocumentId,
          matchedBy: 'body',
          sourceBlockId: 'first-match',
          snippet: '这是一个可以长期维护的知识库。',
        },
      ],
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
      items: [
        {
          documentId,
          matchedBy: 'body',
          sourceBlockId: 'fts-block',
          snippet: 'A cat met a dog near a bird and a fish.',
        },
      ],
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
      items: [
        {
          documentId,
          matchedBy: 'body',
          sourceBlockId: 'fuzzy-block',
          snippet: expect.stringContaining('architecture'),
        },
      ],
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
      items: [
        {
          documentId,
          matchedBy: 'body',
          sourceBlockId: 'continuous-extent-block',
          snippet: expect.stringContaining('arxchitecture'),
        },
      ],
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
      items: [
        {
          documentId,
          matchedBy: 'body',
          sourceBlockId: 'first-fts-block',
          snippet: 'Architecture uses durable indexing patterns.',
        },
      ],
      nextCursor: null,
    });
  });
});

describe('unified capture search', () => {
  it('paginates ties across result types and identical ids with workspace/trash isolation', async () => {
    const actor = await seedWorkspaceOwner(client.db, { member: true });
    const other = await seedWorkspaceOwner(client.db, { member: true });
    const captureService = new CaptureService(new DrizzleCaptureRepository(client.db));
    const created = await captureService.create(actor, {
      clientOperationId: randomUUID(),
      source: 'web',
      rawText: 'TieKey',
    });
    await client.db
      .update(captures)
      .set({ userTitle: 'TieKey', updatedAt: new Date('2026-09-05T00:00:00Z') })
      .where(eq(captures.id, created.captureId));
    await seedDocument({
      id: created.captureId as DocumentId,
      workspaceId: actor.workspaceId,
      title: 'TieKey',
      updatedAt: new Date('2026-09-05T00:00:00Z'),
    });
    const trash = await captureService.create(actor, {
      clientOperationId: randomUUID(),
      source: 'web',
      rawText: 'TieKey',
    });
    await captureService.trash(actor, trash.captureId, 1);
    await captureService.create(other, { clientOperationId: randomUUID(), source: 'web', rawText: 'TieKey' });
    const first = await service.search(actor, { query: 'TieKey', scope: 'all', limit: 1 });
    expect(first.items).toMatchObject([{ type: 'capture', captureId: created.captureId }]);
    const second = await service.search(actor, { query: 'TieKey', scope: 'all', limit: 1, cursor: first.nextCursor! });
    expect(second.items).toMatchObject([{ type: 'document', documentId: created.captureId }]);
    expect(second.nextCursor).toBeNull();
    expect((await service.search(actor, { query: 'TieKey' })).items).toMatchObject([{ type: 'document' }]);
    expect((await service.search(actor, { query: 'TieKey', scope: 'captures' })).items).toMatchObject([
      { type: 'capture' },
    ]);
    expect(
      (await service.search(actor, { query: 'TieKey', scope: 'all', rootDocumentId: created.captureId })).items,
    ).toMatchObject([{ type: 'document' }]);
    expect(
      (await service.search(actor, { query: 'TieKey', scope: 'captures', updatedAfter: '2026-09-06T00:00:00Z' })).items,
    ).toEqual([]);
  });

  it('normalizes both sides of all capture fields and redacts URL secrets in snippets', async () => {
    const actor = await seedWorkspaceOwner(client.db, { member: true });
    const captureService = new CaptureService(new DrizzleCaptureRepository(client.db));
    const receipt = await captureService.create(actor, {
      clientOperationId: randomUUID(),
      source: 'web',
      rawText: 'https://example.test/article?token=secret#private',
      note: '进度：完成 ＡＢＣ cafe\u0301',
    });
    await client.db
      .update(captures)
      .set({ userTitle: '用户：标题', previewTitle: '预览：标题' })
      .where(eq(captures.id, receipt.captureId));
    for (const query of ['用户:标题', '预览:标题', '进度:完成', 'ABC', 'café', 'example.test', 'article']) {
      const page = await service.search(actor, { query, scope: 'captures' });
      expect(page.items).toMatchObject([{ type: 'capture', captureId: receipt.captureId, kind: 'link' }]);
      expect(page.items[0]!.snippet).not.toMatch(/token=|secret|#private/);
    }
    expect((await service.search(actor, { query: '用户:标题', scope: 'captures' })).items[0]!.snippet).toContain(
      '进度：完成',
    );
    const raw = await service.search(actor, { query: 'article', scope: 'captures' });
    expect(raw.items[0]!.snippet).toBe('https://example.test/article');
    const quote = await captureService.create(actor, {
      clientOperationId: randomUUID(),
      source: 'web',
      rawText: '独立摘录',
      sourceUrl: 'https://quote-host.test:8443/article?password=hidden',
    });
    expect((await service.search(actor, { query: 'quote-host.test', scope: 'captures' })).items).toMatchObject([
      { type: 'capture', captureId: quote.captureId, snippet: 'quote-host.test' },
    ]);
    // Unified normalization never changes the literal capture-list contract.
    expect((await captureService.list(actor, { query: '进度：完成' })).items).toHaveLength(1);
    expect((await captureService.list(actor, { query: '进度:完成' })).items).toHaveLength(0);
    expect((await service.search(actor, { query: '', scope: 'all' })).items).toEqual([]);
  });
});

describe('capture search URL presentation regressions', () => {
  it('redacts query/fragment quotes and angles from title/snippet without changing sourceUrl', async () => {
    const actor = await seedWorkspaceOwner(client.db, { member: true });
    const captureService = new CaptureService(new DrizzleCaptureRepository(client.db));
    const sources = [
      "https://example.test/article?token='secret'#private",
      'https://example.test/article?token="secret"#private',
      'https://example.test/article?token=<secret>#private',
      "https://example.test/article#token='secret'",
      'https://example.test/article#token="secret"',
      'https://example.test/article#token=<secret>',
    ];
    for (const source of sources) {
      const receipt = await captureService.create(actor, {
        clientOperationId: randomUUID(),
        source: 'web',
        rawText: source,
        userTitle: source,
        note: source,
      });
      expect((await captureService.get(actor, receipt.captureId)).sourceUrl).toBe(source);
    }
    const results = await service.search(actor, { query: 'article', scope: 'captures' });
    expect(results.items).toHaveLength(sources.length);
    for (const item of results.items) {
      expect(item).toMatchObject({
        type: 'capture',
        title: 'https://example.test/article',
        snippet: 'https://example.test/article',
      });
    }
  });

  it('searches a hostname and falls back to it for a valid uppercase scheme source', async () => {
    const actor = await seedWorkspaceOwner(client.db, { member: true });
    const captureService = new CaptureService(new DrizzleCaptureRepository(client.db));
    const sourceUrl = 'HTTPS://Upper-Host.test:8443/article?secret=private';
    const receipt = await captureService.create(actor, {
      clientOperationId: randomUUID(),
      source: 'web',
      rawText: '不含链接的摘录',
      sourceUrl,
    });
    const results = await service.search(actor, { query: 'upper-host.test', scope: 'captures' });
    expect(results.items).toMatchObject([
      {
        type: 'capture',
        captureId: receipt.captureId,
        title: 'upper-host.test',
        snippet: 'upper-host.test',
        sourceUrl,
      },
    ]);
  });
});

describe('WHATWG source projection and legacy backfill', () => {
  it.each([
    ['https:example.test/article?token=secret#private', 'example.test'],
    ['HTTPS:/example.test/article?token=secret#private', 'example.test'],
    [String.raw`https:\\example.test\article?token=secret#private`, 'example.test'],
    ['HTTPS://example.test/article?token=secret#private', 'example.test'],
    ['https://ex%61mple.test/article?token=secret#private', 'example.test'],
    ['https://例子.测试/article?token=secret#private', 'xn--fsqu00a.xn--0zwm56d'],
    ['https://127.1/article?token=secret#private', '127.0.0.1'],
  ])('creates and searches canonical hostname while preserving source %s', async (sourceUrl, hostname) => {
    const actor = await seedWorkspaceOwner(client.db, { member: true });
    const captureService = new CaptureService(new DrizzleCaptureRepository(client.db));
    const receipt = await captureService.create(actor, {
      clientOperationId: randomUUID(),
      source: 'web',
      rawText: '不含链接的摘录',
      sourceUrl,
    });
    const byHost = await service.search(actor, { query: hostname, scope: 'captures' });
    expect(byHost.items).toMatchObject([
      { type: 'capture', captureId: receipt.captureId, title: hostname, snippet: hostname, sourceUrl },
    ]);
    expect((await captureService.get(actor, receipt.captureId)).sourceUrl).toBe(sourceUrl);
    expect(await captureService.get(actor, receipt.captureId)).not.toHaveProperty('sourceHostname');
    await captureService.update(actor, receipt.captureId, { baseRevision: 1, userTitle: sourceUrl, note: sourceUrl });
    const byText = await service.search(actor, { query: 'article', scope: 'captures' });
    expect(byText.items).toMatchObject([
      {
        type: 'capture',
        title: `${new URL(sourceUrl).origin}/article`,
        snippet: `${new URL(sourceUrl).origin}/article`,
        sourceUrl,
      },
    ]);
    // Simulate a row from before the nullable-column migration and exercise repair.
    const [before] = await client.db.select().from(captures).where(eq(captures.id, receipt.captureId));
    await client.db.update(captures).set({ sourceHostname: null }).where(eq(captures.id, receipt.captureId));
    const fresh = new SearchService(new PostgresSearchAdapter(client.db));
    await expect(fresh.search(actor, { query: hostname, scope: 'captures' })).rejects.toThrow();
    await backfillCaptureSourceHostnames(client.db);
    expect((await fresh.search(actor, { query: hostname, scope: 'captures' })).items).toHaveLength(1);
    await client.db.transaction(
      async tx => {
        const readOnly = new SearchService(new PostgresSearchAdapter(tx as unknown as typeof client.db));
        expect((await readOnly.search(actor, { query: hostname, scope: 'captures' })).items).toHaveLength(1);
      },
      { accessMode: 'read only' },
    );
    const [after] = await client.db.select().from(captures).where(eq(captures.id, receipt.captureId));
    expect(after).toEqual(before);
  });

  it('explicitly upgrades multiple batches across workspaces and terminates invalid legacy sources', async () => {
    const actor = await seedWorkspaceOwner(client.db, { member: true });
    const other = await seedWorkspaceOwner(client.db, { member: true });
    const captureService = new CaptureService(new DrizzleCaptureRepository(client.db));
    const seed = await captureService.create(actor, {
      clientOperationId: randomUUID(),
      source: 'web',
      rawText: 'legacy',
      sourceUrl: 'https:legacy-host.test/article',
    });
    const foreign = await captureService.create(other, {
      clientOperationId: randomUUID(),
      source: 'web',
      rawText: 'legacy',
      sourceUrl: 'https:legacy-host.test/article',
    });
    const [template] = await client.db.select().from(captures).where(eq(captures.id, seed.captureId));
    await client.db.insert(captures).values(
      Array.from({ length: 105 }, () => ({
        ...template!,
        id: randomUUID(),
        clientOperationId: randomUUID(),
        sourceHostname: null,
      })),
    );
    await client.db.update(captures).set({ sourceHostname: null }).where(eq(captures.id, foreign.captureId));
    const invalid = await captureService.create(actor, {
      clientOperationId: randomUUID(),
      source: 'web',
      rawText: 'invalid legacy',
    });
    await client.db
      .update(captures)
      .set({ sourceUrl: 'not a valid legacy URL', sourceHostname: null })
      .where(eq(captures.id, invalid.captureId));
    const transaction = client.db.transaction.bind(client.db);
    const interrupted = vi
      .spyOn(client.db, 'transaction')
      .mockImplementationOnce((...args) => transaction(...args))
      .mockRejectedValueOnce(new Error('interrupted upgrade'));
    try {
      await expect(backfillCaptureSourceHostnames(client.db)).rejects.toThrow('interrupted upgrade');
    } finally {
      interrupted.mockRestore();
    }
    const partial = await client.db.select().from(captures).where(eq(captures.workspaceId, actor.workspaceId));
    expect(partial.some(row => row.sourceHostname === null)).toBe(true);
    expect(partial.filter(row => row.sourceHostname !== null).length).toBeGreaterThan(1);
    await backfillCaptureSourceHostnames(client.db);
    const pages = await Promise.all(
      Array.from({ length: 3 }, () =>
        service.search(actor, { query: 'legacy-host.test', scope: 'captures', limit: 50 }),
      ),
    );
    for (const page of pages) expect(page.items).toHaveLength(50);
    const rows = await client.db.select().from(captures).where(eq(captures.workspaceId, actor.workspaceId));
    expect(rows.every(row => row.sourceHostname !== null)).toBe(true);
    expect(rows.find(row => row.id === invalid.captureId)?.sourceHostname).toBe('');
    const [untouched] = await client.db.select().from(captures).where(eq(captures.id, foreign.captureId));
    expect(untouched?.sourceHostname).toBe('legacy-host.test');
  });

  it('projects the complete raw fallback before truncating a credential-bearing embedded URL', async () => {
    const actor = await seedWorkspaceOwner(client.db, { member: true });
    const captureService = new CaptureService(new DrizzleCaptureRepository(client.db));
    const rawText = `记录 https:${'sensitive'.repeat(30)}:password@example.test/article?token=secret#private`;
    await captureService.create(actor, { clientOperationId: randomUUID(), source: 'web', rawText });
    const page = await service.search(actor, { query: '记录', scope: 'captures' });
    expect(page.items).toMatchObject([
      { type: 'capture', title: '记录 https://example.test/article', snippet: '记录 https://example.test/article' },
    ]);
  });
});
