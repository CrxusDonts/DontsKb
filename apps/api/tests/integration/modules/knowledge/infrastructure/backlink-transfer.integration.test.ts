import { randomUUID } from 'node:crypto';
import { createEmptyDocument } from '@dontskb/editor';
import type { DocumentId } from '@dontskb/shared';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, expect, it } from 'vitest';
import { createDatabaseClient } from '../../../../../src/db/client';
import * as schema from '../../../../../src/db/schema';
import { DrizzleDocumentLinkRepository } from '../../../../../src/modules/knowledge/infrastructure/drizzle-document-link-repository';
import { requireIntegrationDatabaseUrl } from '../../../../support/integration-database';
import { seedWorkspaceOwner } from '../../../../support/integration-seeds';
const client = createDatabaseClient(requireIntegrationDatabaseUrl());
afterAll(() => client.close());
it('transfers each unique source body once while preserving all occurrences and snapshot isolation', async () => {
  const actor = await seedWorkspaceOwner(client.db);
  const source = randomUUID() as DocumentId;
  const target = randomUUID() as DocumentId;
  const now = new Date();
  const content = createEmptyDocument('block-a');
  content.content = ['block-a', 'block-b'].map(blockId => ({
    type: 'paragraph',
    attrs: { blockId },
    content: [{ type: 'text', text: `${blockId} ${'文'.repeat(300)}` }],
  }));
  try {
    await client.db.insert(schema.documents).values(
      [source, target].map(id => ({
        id,
        workspaceId: actor.workspaceId,
        title: 'Before',
        sortOrder: 'a0',
        content,
        contentSchemaVersion: 1,
        revision: 1,
        createdAt: now,
        updatedAt: now,
      })),
    );
    await client.db.insert(schema.documentLinks).values(
      ['block-a', 'block-b'].map((sourceBlockId, index) => ({
        workspaceId: actor.workspaceId,
        sourceDocumentId: source,
        targetDocumentId: target,
        createdAt: now,
        sourceBlockId,
        targetBlockId: `target-${index}`,
      })),
    );
    const queries: string[] = [];
    const db = drizzle({
      client: client.db.$client,
      schema,
      logger: {
        logQuery(query) {
          queries.push(query);
        },
      },
    });
    const result = await new DrizzleDocumentLinkRepository(db).listBacklinks(actor.workspaceId, target);
    expect(result).toHaveLength(2);
    expect(result.map(row => [row.sourceBlockId, row.targetBlockId]).sort()).toEqual([
      ['block-a', 'target-0'],
      ['block-b', 'target-1'],
    ]);
    for (const row of result) expect(row.sourceExcerpt).toBe(`${row.sourceBlockId} ${'文'.repeat(300)}`.slice(0, 240));
    const relationQuery = queries.find(query => query.includes('join "documents"'))!;
    expect(relationQuery).not.toContain('"content"');
    expect(queries.filter(query => query.startsWith('select') && query.includes('"content"'))).toHaveLength(1);
    expect(queries).toContain('begin isolation level repeatable read read only');
  } finally {
    await client.db.delete(schema.documents).where(eq(schema.documents.workspaceId, actor.workspaceId));
    await client.db.delete(schema.workspaces).where(eq(schema.workspaces.id, actor.workspaceId));
  }
});
