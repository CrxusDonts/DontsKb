import { createEmptyDocument } from '@dontskb/editor';
import type { DocumentId, WorkspaceId } from '@dontskb/shared';
import { drizzle } from 'drizzle-orm/node-postgres';
import { expect, it } from 'vitest';
import * as schema from '../../../../../src/db/schema';
import { DrizzleDocumentRepository } from '../../../../../src/modules/knowledge/infrastructure/drizzle-document-repository';
import { DrizzleDocumentWriteAdapter } from '../../../../../src/modules/knowledge/infrastructure/drizzle-document-write-adapter';

const workspaceId = '00000000-0000-4000-8000-000000000001' as WorkspaceId;
const id = '00000000-0000-4000-8000-000000000002' as DocumentId;
const now = new Date('2026-09-18T00:00:00Z');
function fixture(title = 'Selected') {
  const queries: string[] = [];
  const row: Record<string, unknown> = {
    id,
    workspace_id: workspaceId,
    title,
    preview_text: title === '未命名页面' ? '第一句。第二句。' : '',
    parent_id: null,
    sort_order: 'a0',
    manual_sort_order: false,
    content: createEmptyDocument('block'),
    content_schema_version: 7,
    revision: 1,
    status: 'active',
    trashed_at: null,
    trash_batch_id: null,
    created_at: now.toISOString(),
    updated_at: now.toISOString(),
  };
  const client = {
    async query(query: { text: string }) {
      const text = query.text;
      queries.push(text);
      if (text.startsWith('select') && text.includes('from "documents"')) {
        const fields = text.includes('preview_text')
          ? [
              'id',
              'workspace_id',
              'title',
              'parent_id',
              'sort_order',
              'manual_sort_order',
              'revision',
              'status',
              'trashed_at',
              'trash_batch_id',
              'created_at',
              'updated_at',
              'preview_text',
            ]
          : [...text.split(' from ')[0]!.matchAll(/"(\w+)"/g)].map(m => m[1]!);
        const selected = fields.map(f => row[f]);
        return {
          rows: text.includes('"id" =')
            ? [selected]
            : [
                selected,
                fields.map(f =>
                  f === 'id' ? '00000000-0000-4000-8000-000000000003' : f === 'content_schema_version' ? 999 : row[f],
                ),
              ],
        };
      }
      if (text.startsWith('update "documents"')) {
        row.revision = 2;
        row.sort_order = 'a1';
        return { rows: [[2]] };
      }
      return { rows: [] };
    },
  };
  return { queries, db: drizzle({ client: client as never, schema }) };
}
it('lists tree metadata without loading or decoding any document body', async () => {
  const { db, queries } = fixture();
  const repository = new DrizzleDocumentRepository(db);
  const rows = await repository.listTree(workspaceId);
  expect(rows.map(row => row.title)).toEqual(['Selected', 'Selected']);
  expect(rows[0]).not.toHaveProperty('content');
  expect(queries.join('\n')).not.toContain('"content"');
});
it('moves metadata under CAS without rewriting content projections or decoding unrelated bodies', async () => {
  const { db, queries } = fixture();
  const writer = new DrizzleDocumentWriteAdapter(db);
  const result = await writer.mutateTree(workspaceId, current => {
    expect(current[0]).not.toHaveProperty('content');
    const tree = { ...current[0]!, sortOrder: 'a1', revision: 2, updatedAt: now };
    return { document: tree, writes: [], treeWrites: [{ tree, expectedRevision: 1 }] };
  });
  expect(result.revision).toBe(2);
  expect(result.content).toEqual(createEmptyDocument('block'));
  expect(queries.filter(q => q.startsWith('update "documents"'))[0]).not.toContain('"content"');
  expect(queries.some(q => /(?:delete from|insert into) "document_(?:search|links|asset_references)"/.test(q))).toBe(
    false,
  );
});

it('returns bounded text projection for unnamed navigation labels without reading JSON bodies', async () => {
  const { db, queries } = fixture('未命名页面');
  const rows = await new DrizzleDocumentRepository(db).listTree(workspaceId);
  expect(rows[0]).toMatchObject({ title: '未命名页面', previewText: '第一句。第二句。' });
  expect(queries).toHaveLength(1);
  expect(queries[0]).toContain('body_text');
  expect(queries[0]).toContain('left(');
  expect(queries[0]).not.toContain('"content"');
});
