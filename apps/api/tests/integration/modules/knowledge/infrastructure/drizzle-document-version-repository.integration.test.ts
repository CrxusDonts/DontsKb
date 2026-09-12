import { CURRENT_CONTENT_SCHEMA_VERSION, type EditorDocument } from '@dontskb/editor';
import type { DocumentId, UserId, WorkspaceId } from '@dontskb/shared';
import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';

import { createDatabaseClient } from '../../../../../src/db/client';
import {
  assets,
  documentAssetReferences,
  documentLinks,
  documentSearch,
  documentTags,
  documentVersions,
  documents,
  tags,
  user,
  workspaces,
} from '../../../../../src/db/schema';
import { Document, RevisionConflictError } from '../../../../../src/modules/knowledge/domain/document';
import { DrizzleDocumentVersionRepository } from '../../../../../src/modules/knowledge/infrastructure/drizzle-document-version-repository';
import { DrizzleDocumentWriteAdapter } from '../../../../../src/modules/knowledge/infrastructure/drizzle-document-write-adapter';

const databaseUrl = process.env.DATABASE_URL;
if (databaseUrl === undefined) throw new Error('DATABASE_URL is required for PostgreSQL integration tests.');
const client = createDatabaseClient(databaseUrl);
const writer = new DrizzleDocumentWriteAdapter(client.db);
const versions = new DrizzleDocumentVersionRepository(client.db);

afterAll(async () => client.close());

function linkedAssetContent(
  blockId: string,
  label: string,
  targetDocumentId: string,
  assetId: string,
  imageId: string,
  diagramSourceId: string,
): EditorDocument {
  return {
    type: 'doc',
    content: [
      {
        type: 'heading',
        attrs: { blockId, level: 2 },
        content: [{ type: 'text', text: label }],
      },
      {
        type: 'paragraph',
        attrs: { blockId: `${blockId}-link` },
        content: [
          {
            type: 'internalLink',
            attrs: { targetDocumentId, targetBlockId: null, label: `Link ${label}` },
          },
        ],
      },
      {
        type: 'columns',
        attrs: { blockId: `${blockId}-columns`, ratios: [50, 50] },
        content: [
          {
            type: 'column',
            attrs: { blockId: `${blockId}-left` },
            content: [
              {
                type: 'assetImage',
                attrs: {
                  blockId: `${blockId}-image`,
                  assetId: imageId,
                  filename: 'preview.png',
                  mimeType: 'image/png',
                  size: 10,
                  alt: `${label} preview`,
                  widthPercent: 100,
                  alignment: 'left',
                },
              },
            ],
          },
          {
            type: 'column',
            attrs: { blockId: `${blockId}-right` },
            content: [
              {
                type: 'diagram',
                attrs: {
                  blockId: `${blockId}-diagram`,
                  title: `${label} diagram`,
                  sourceAssetId: diagramSourceId,
                  previewAssetId: imageId,
                },
              },
            ],
          },
        ],
      },
      {
        type: 'attachment',
        attrs: {
          blockId: `${blockId}-asset`,
          assetId,
          filename: `${label}.pdf`,
          mimeType: 'application/pdf',
          size: 10,
        },
      },
    ],
  };
}

describe('document version persistence', () => {
  it('returns the persisted immutable version metadata when a moved revision deduplicates its checkpoint', async () => {
    const workspaceId = randomUUID() as WorkspaceId;
    const userId = randomUUID() as UserId;
    const documentId = randomUUID() as DocumentId;
    const createdAt = new Date('2026-09-05T02:00:00.000Z');
    const movedAt = new Date('2026-09-05T02:01:00.000Z');
    const checkpointAt = new Date('2026-09-05T02:02:00.000Z');
    const sourceContent: EditorDocument = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'immutable-source-block' },
          content: [{ type: 'text', text: 'Immutable source body' }],
        },
      ],
    };
    await client.db.insert(user).values({
      id: userId,
      name: 'Immutable owner',
      email: `${userId}@example.test`,
      emailVerified: true,
      createdAt,
      updatedAt: createdAt,
    });
    await client.db
      .insert(workspaces)
      .values({ id: workspaceId, name: 'Immutable versions', createdAt, updatedAt: createdAt });
    const created = Document.create({
      id: documentId,
      workspaceId,
      title: 'Immutable title',
      content: sourceContent,
      now: createdAt,
    });
    await writer.persist({
      document: created,
      expectedRevision: null,
      history: { actorId: userId, source: 'web', reason: 'initial', now: createdAt },
    });

    const moved = await writer.mutateTree(workspaceId, current => {
      const snapshot = current.find(document => document.id === documentId)!;
      const document = Document.hydrate(snapshot);
      document.move({ parentId: null, sortOrder: 'moved', baseRevision: 1, now: movedAt });
      return {
        document: document.snapshot(),
        writes: [
          {
            document,
            expectedRevision: 1,
          },
        ],
      };
    });
    expect(moved.revision).toBe(2);

    const before = await versions.list(workspaceId, documentId, { limit: 20 });
    const stored = before.items[0]!;
    const checkpoint = await writer.checkpoint({
      workspaceId,
      documentId,
      actorId: userId,
      baseRevision: 2,
      now: checkpointAt,
    });
    const after = await versions.list(workspaceId, documentId, { limit: 20 });
    const fetched = await versions.findVersion(workspaceId, documentId, stored.id);

    expect(checkpoint).toEqual(stored);
    expect(after.items).toEqual([stored]);
    expect(fetched?.metadata()).toEqual(stored);
    expect(fetched?.snapshot().content).toEqual(sourceContent);
    expect(checkpoint).toMatchObject({
      id: stored.id,
      reason: 'initial',
      revision: 1,
      createdAt,
    });
  });

  it('applies ten-minute checkpoints, deduplicates explicit checkpoints and atomically restores every projection', async () => {
    const workspaceId = randomUUID() as WorkspaceId;
    const userId = randomUUID() as UserId;
    const documentId = randomUUID() as DocumentId;
    const parentId = randomUUID() as DocumentId;
    const targetA = randomUUID() as DocumentId;
    const targetC = randomUUID() as DocumentId;
    const assetA = randomUUID();
    const assetC = randomUUID();
    const tagId = randomUUID();
    const imageId = randomUUID();
    const diagramSourceId = randomUUID();
    const t0 = new Date('2026-09-05T00:00:00.000Z');
    await client.db.insert(user).values({
      id: userId,
      name: 'Version owner',
      email: `${userId}@example.test`,
      emailVerified: true,
      createdAt: t0,
      updatedAt: t0,
    });
    await client.db.insert(workspaces).values({ id: workspaceId, name: 'Versions', createdAt: t0, updatedAt: t0 });
    await client.db.insert(assets).values([
      {
        id: assetA,
        workspaceId,
        uploadedBy: userId,
        filename: 'A.pdf',
        mimeType: 'application/pdf',
        size: 10,
        sha256: 'a'.repeat(64),
        storageKey: `workspaces/${workspaceId}/assets/${t0.toISOString().slice(0, 10).replaceAll('-', '/')}/${assetA}/original.pdf`,
        status: 'active',
        createdAt: t0,
      },
      {
        id: assetC,
        workspaceId,
        uploadedBy: userId,
        filename: 'C.pdf',
        mimeType: 'application/pdf',
        size: 10,
        sha256: 'c'.repeat(64),
        storageKey: `workspaces/${workspaceId}/assets/${t0.toISOString().slice(0, 10).replaceAll('-', '/')}/${assetC}/original.pdf`,
        status: 'active',
        createdAt: t0,
      },
      {
        id: imageId,
        workspaceId,
        uploadedBy: userId,
        filename: 'preview.png',
        mimeType: 'image/png',
        size: 10,
        sha256: 'b'.repeat(64),
        storageKey: `workspaces/${workspaceId}/assets/2026/09/05/${imageId}/original.png`,
        status: 'active',
        createdAt: t0,
      },
      {
        id: diagramSourceId,
        workspaceId,
        uploadedBy: userId,
        filename: 'source.json',
        mimeType: 'application/json',
        size: 10,
        sha256: 'd'.repeat(64),
        storageKey: `workspaces/${workspaceId}/assets/2026/09/05/${diagramSourceId}/original.json`,
        status: 'active',
        createdAt: t0,
      },
    ]);

    const parent = Document.create({
      id: parentId,
      workspaceId,
      title: 'Parent',
      content: { type: 'doc', content: [{ type: 'paragraph', attrs: { blockId: 'parent-block' } }] },
      now: t0,
    });
    await writer.persist({ document: parent, expectedRevision: null });
    const contentA = linkedAssetContent('heading-a', 'Version A', targetA, assetA, imageId, diagramSourceId);
    const created = Document.create({
      id: documentId,
      workspaceId,
      parentId,
      title: 'Title A',
      content: contentA,
      now: t0,
    });
    await writer.persist({
      document: created,
      expectedRevision: null,
      history: { actorId: userId, source: 'web', reason: 'initial', now: t0 },
    });
    await client.db
      .insert(tags)
      .values({ id: tagId, workspaceId, name: 'Keep', normalizedName: 'keep', createdAt: t0 });
    await client.db.insert(documentTags).values({ documentId, tagId });

    const contentB = linkedAssetContent('heading-b', 'Version B', targetC, assetC, imageId, diagramSourceId);
    const revision2 = Document.hydrate(created.snapshot());
    revision2.update({
      title: 'Title B',
      content: contentB,
      baseRevision: 1,
      now: new Date('2026-09-05T00:09:59.999Z'),
    });
    await writer.persist({
      document: revision2,
      expectedRevision: 1,
      history: { actorId: userId, source: 'web', reason: 'interval', now: new Date('2026-09-05T00:09:59.999Z') },
    });

    expect(
      await client.db.select().from(documentVersions).where(eq(documentVersions.documentId, documentId)),
    ).toHaveLength(1);
    const contentC = linkedAssetContent('heading-c', 'Version C', targetC, assetC, imageId, diagramSourceId);
    const revision3 = Document.hydrate(revision2.snapshot());
    revision3.update({
      title: 'Title C',
      content: contentC,
      baseRevision: 2,
      now: new Date('2026-09-05T00:10:00.000Z'),
    });
    await writer.persist({
      document: revision3,
      expectedRevision: 2,
      history: { actorId: userId, source: 'web', reason: 'interval', now: new Date('2026-09-05T00:10:00.000Z') },
    });

    const page = await versions.list(workspaceId, documentId, { limit: 20 });
    expect(page.items.map(({ reason, revision }) => ({ reason, revision }))).toEqual([
      { reason: 'interval', revision: 3 },
      { reason: 'initial', revision: 1 },
    ]);
    const initial = page.items[1]!;
    const unchanged = await writer.checkpoint({
      workspaceId,
      documentId,
      actorId: userId,
      baseRevision: 3,
      now: new Date('2026-09-05T00:11:00.000Z'),
    });
    expect(unchanged.id).toBe(page.items[0]!.id);
    expect(
      await client.db.select().from(documentVersions).where(eq(documentVersions.documentId, documentId)),
    ).toHaveLength(2);

    const restored = await writer.restore({
      workspaceId,
      documentId,
      versionId: initial.id,
      actorId: userId,
      baseRevision: 3,
      now: new Date('2026-09-05T00:12:00.000Z'),
    });
    expect(restored).toMatchObject({ revision: 4, title: 'Title A', content: contentA, parentId });
    await expect(client.db.select().from(documentTags).where(eq(documentTags.documentId, documentId))).resolves.toEqual(
      [{ documentId, tagId }],
    );
    await expect(
      client.db
        .select({ targetDocumentId: documentLinks.targetDocumentId })
        .from(documentLinks)
        .where(eq(documentLinks.sourceDocumentId, documentId)),
    ).resolves.toEqual([{ targetDocumentId: targetA }]);
    await expect(
      client.db
        .select({ bodyText: documentSearch.bodyText })
        .from(documentSearch)
        .where(eq(documentSearch.documentId, documentId)),
    ).resolves.toEqual([
      { bodyText: 'Version A\nLink Version A\nVersion A preview\nVersion A diagram\nVersion A.pdf' },
    ]);
    await expect(
      client.db
        .select({ assetId: documentAssetReferences.assetId })
        .from(documentAssetReferences)
        .where(
          and(eq(documentAssetReferences.workspaceId, workspaceId), eq(documentAssetReferences.documentId, documentId)),
        ),
    ).resolves.toEqual(
      expect.arrayContaining([{ assetId: assetA }, { assetId: imageId }, { assetId: diagramSourceId }]),
    );
    await expect(
      client.db.select().from(documentAssetReferences).where(eq(documentAssetReferences.documentId, documentId)),
    ).resolves.toHaveLength(4);
    const afterRestore = await versions.list(workspaceId, documentId, { limit: 20 });
    expect(afterRestore.items.slice(0, 2).map(({ reason, title }) => ({ reason, title }))).toEqual(
      expect.arrayContaining([
        { reason: 'restore', title: 'Title A' },
        { reason: 'before-restore', title: 'Title C' },
      ]),
    );
    expect((await versions.findVersion(workspaceId, documentId, initial.id))?.snapshot().content).toEqual(contentA);

    const documentBeforeConflict = await client.db.select().from(documents).where(eq(documents.id, documentId));
    const versionsBeforeConflict = await client.db
      .select()
      .from(documentVersions)
      .where(eq(documentVersions.documentId, documentId));
    await expect(
      writer.restore({
        workspaceId,
        documentId,
        versionId: initial.id,
        actorId: userId,
        baseRevision: 3,
        now: new Date('2026-09-05T00:13:00.000Z'),
      }),
    ).rejects.toBeInstanceOf(RevisionConflictError);
    await expect(client.db.select().from(documents).where(eq(documents.id, documentId))).resolves.toEqual(
      documentBeforeConflict,
    );
    await expect(
      client.db.select().from(documentVersions).where(eq(documentVersions.documentId, documentId)),
    ).resolves.toEqual(versionsBeforeConflict);
  });

  it('deduplicates an immediate checkpoint against the restored revision when the restore pair shares a timestamp', async () => {
    const workspaceId = randomUUID() as WorkspaceId;
    const userId = randomUUID() as UserId;
    const documentId = randomUUID() as DocumentId;
    const now = new Date('2026-09-05T01:00:00.000Z');
    const restoredContent: EditorDocument = {
      type: 'doc',
      content: [
        { type: 'paragraph', attrs: { blockId: 'restored-block' }, content: [{ type: 'text', text: 'Restored A' }] },
      ],
    };
    const beforeRestoreContent: EditorDocument = {
      type: 'doc',
      content: [
        { type: 'paragraph', attrs: { blockId: 'before-block' }, content: [{ type: 'text', text: 'Before B' }] },
      ],
    };
    await client.db.insert(user).values({
      id: userId,
      name: 'Dedupe owner',
      email: `${userId}@example.test`,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    });
    await client.db.insert(workspaces).values({ id: workspaceId, name: 'Dedupe', createdAt: now, updatedAt: now });
    const restored = Document.create({
      id: documentId,
      workspaceId,
      title: 'Restored A',
      content: restoredContent,
      now,
    });
    restored.update({ content: restoredContent, baseRevision: 1, now });
    restored.update({ content: restoredContent, baseRevision: 2, now });
    restored.update({ content: restoredContent, baseRevision: 3, now });
    await writer.persist({ document: restored, expectedRevision: null });

    const idSuffix = randomUUID().slice(-12);
    const beforeRestoreId = `ffffffff-ffff-4fff-bfff-${idSuffix}`;
    const restoreId = `00000000-0000-4000-8000-${idSuffix}`;
    await client.db.insert(documentVersions).values([
      {
        id: beforeRestoreId,
        workspaceId,
        documentId,
        revision: 3,
        contentSchemaVersion: 1,
        title: 'Before B',
        content: beforeRestoreContent,
        actorId: userId,
        source: 'web',
        reason: 'before-restore',
        summary: 'Before B',
        createdAt: now,
      },
      {
        id: restoreId,
        workspaceId,
        documentId,
        revision: 4,
        // Restoring a legacy snapshot now produces a current-version document.
        contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
        title: 'Restored A',
        content: restoredContent,
        actorId: userId,
        source: 'web',
        reason: 'restore',
        summary: 'Restored A',
        createdAt: now,
      },
    ]);

    const checkpoint = await writer.checkpoint({ workspaceId, documentId, actorId: userId, baseRevision: 4, now });

    expect(checkpoint.id).toBe(restoreId);
    await expect(
      client.db.select().from(documentVersions).where(eq(documentVersions.documentId, documentId)),
    ).resolves.toHaveLength(2);
  });
});

it('prunes every excess version atomically while retaining other documents', async () => {
  const workspaceId = randomUUID() as WorkspaceId;
  const userId = randomUUID() as UserId;
  const documentId = randomUUID() as DocumentId;
  const otherId = randomUUID() as DocumentId;
  const now = new Date('2026-09-09T00:00:00Z');
  await client.db.insert(user).values({
    id: userId,
    name: 'Retention owner',
    email: `${userId}@example.test`,
    emailVerified: true,
    createdAt: now,
    updatedAt: now,
  });
  await client.db.insert(workspaces).values({ id: workspaceId, name: 'Retention', createdAt: now, updatedAt: now });
  const content: EditorDocument = { type: 'doc', content: [{ type: 'paragraph', attrs: { blockId: 'retained' } }] };
  const document = Document.create({ id: documentId, workspaceId, title: 'Newest', content, now });
  for (let revision = 1; revision < 36; revision++)
    document.update({ title: `Newest ${revision}`, baseRevision: revision, now });
  await writer.persist({ document, expectedRevision: null });
  const other = Document.create({ id: otherId, workspaceId, title: 'Other', content, now });
  await writer.persist({
    document: other,
    expectedRevision: null,
    history: { actorId: userId, source: 'web', reason: 'initial', now },
  });
  await client.db.insert(documentVersions).values(
    Array.from({ length: 35 }, (_, index) => ({
      id: randomUUID(),
      workspaceId,
      documentId,
      revision: index + 1,
      contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
      title: `Old ${index}`,
      content,
      actorId: userId,
      source: 'web',
      reason: 'checkpoint',
      summary: '',
      createdAt: now,
    })),
  );
  const checkpoint = await writer.checkpoint({ workspaceId, documentId, actorId: userId, baseRevision: 36, now });
  const retained = await client.db.select().from(documentVersions).where(eq(documentVersions.documentId, documentId));
  expect(retained).toHaveLength(20);
  expect(retained.map(row => row.revision).sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 17));
  expect(retained.some(row => row.id === checkpoint.id)).toBe(true);
  expect(await client.db.select().from(documentVersions).where(eq(documentVersions.documentId, otherId))).toHaveLength(
    1,
  );
  const beforeConflict = retained.map(row => row.id).sort();
  await expect(
    writer.checkpoint({ workspaceId, documentId, actorId: userId, baseRevision: 35, now }),
  ).rejects.toBeInstanceOf(RevisionConflictError);
  expect(
    (await client.db.select().from(documentVersions).where(eq(documentVersions.documentId, documentId)))
      .map(row => row.id)
      .sort(),
  ).toEqual(beforeConflict);
  const restoreTarget = retained.find(row => row.revision === 17)!;
  const restored = await writer.restore({
    workspaceId,
    documentId,
    versionId: restoreTarget.id as never,
    actorId: userId,
    baseRevision: 36,
    now: new Date(now.getTime() + 1000),
  });
  expect(restored.title).toBe(restoreTarget.title);
  const afterRestore = await client.db
    .select()
    .from(documentVersions)
    .where(eq(documentVersions.documentId, documentId));
  expect(afterRestore).toHaveLength(20);
  expect(afterRestore.map(row => row.reason)).toEqual(expect.arrayContaining(['before-restore', 'restore']));
});
