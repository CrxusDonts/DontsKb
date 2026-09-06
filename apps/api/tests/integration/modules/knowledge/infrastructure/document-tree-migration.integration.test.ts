import { createEmptyDocument } from '@dontskb/editor';
import { sql } from 'drizzle-orm';
import { generateKeyBetween } from 'fractional-indexing';
import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';

import { createDatabaseClient } from '../../../../../src/db/client';
import { documents } from '../../../../../src/db/schema';

const databaseUrl = process.env.DATABASE_URL;
if (databaseUrl === undefined) throw new Error('DATABASE_URL is required for PostgreSQL integration tests.');
const client = createDatabaseClient(databaseUrl);
afterAll(() => client.close());

describe('legacy document tree migration', () => {
  it('backfills legacy equal keys deterministically per parent and workspace into valid insertable fractional keys', async () => {
    await client.db.transaction(async (transaction) => {
      // The temporary table shadows the migrated public table only on this transaction connection.
      await transaction.execute(sql`create temporary table documents (like public.documents including defaults) on commit drop`);
      const workspaceId = '00000000-0000-4000-8000-000000000001';
      const otherWorkspaceId = '00000000-0000-4000-8000-000000000002';
      const ids = [1, 2, 3, 4, 5].map((value) => `00000000-0000-4000-9000-${String(value).padStart(12, '0')}`);
      for (const index of [2, 0, 1, 3, 4]) {
        await transaction.insert(documents).values({
          id: ids[index]!, workspaceId: index === 4 ? otherWorkspaceId : workspaceId,
          title: `Legacy ${index}`, content: createEmptyDocument(`block-${index}`), revision: 1,
          parentId: index === 3 ? ids[0]! : null,
          createdAt: new Date('2026-09-05T00:00:00Z'), updatedAt: new Date('2026-09-05T00:00:00Z'),
        });
      }
      const migration = readFileSync(new URL('../../../../../src/db/migrations/0002_document_tree.sql', import.meta.url), 'utf8');
      for (const statement of migration.split('--> statement-breakpoint')) {
        await transaction.execute(sql.raw(statement));
      }
      const rows = await transaction.select().from(documents);
      const roots = rows.filter((row) => row.workspaceId === workspaceId && row.parentId === null)
        .sort((left, right) => left.sortOrder < right.sortOrder ? -1 : 1);
      expect(roots.map(({ id }) => id)).toEqual(ids.slice(0, 3));
      expect(new Set(roots.map(({ sortOrder }) => sortOrder)).size).toBe(3);
      expect(roots.map(({ revision }) => revision)).toEqual([2, 2, 2]);
      expect(rows.find((row) => row.id === ids[3])?.sortOrder).toBe('a0');
      expect(rows.find((row) => row.id === ids[4])?.sortOrder).toBe('a0');
      expect(rows.find((row) => row.id === ids[1])?.content).toEqual(createEmptyDocument('block-1'));
      const inserted = generateKeyBetween(roots[0]!.sortOrder, roots[1]!.sortOrder);
      expect(roots[0]!.sortOrder < inserted && inserted < roots[1]!.sortOrder).toBe(true);
      expect(() => generateKeyBetween(null, roots[0]!.sortOrder)).not.toThrow();
      expect(() => generateKeyBetween(roots.at(-1)!.sortOrder, null)).not.toThrow();
    });
  });
});
