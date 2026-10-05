import { createEmptyDocument } from '@dontskb/editor';
import type { DocumentId, UserId, WorkspaceId } from '@dontskb/shared';
import { drizzle } from 'drizzle-orm/node-postgres';
import { describe, expect, it } from 'vitest';
import * as schema from '../../../../../src/db/schema';
import { IdempotencyConflictError } from '../../../../../src/modules/knowledge/application/document-changes-errors';
import { DrizzleDocumentWriteAdapter } from '../../../../../src/modules/knowledge/infrastructure/drizzle-document-write-adapter';

const workspaceId = '00000000-0000-4000-8000-000000000001' as WorkspaceId;
const documentId = '00000000-0000-4000-8000-000000000002' as DocumentId;
const actorId = '00000000-0000-4000-8000-000000000003' as UserId;
const operationId = '00000000-0000-4000-8000-000000000004';
const creation = { actorId, operationId, requestHash: 'same' };

function receiptProbe(hash = 'same') {
  const events: string[] = [];
  const client = {
    async query(query: { text: string }, params: unknown[]) {
      const text = query.text;
      if (text === 'begin' || text === 'commit' || text === 'rollback') {
        events.push(text);
        return { rows: [] };
      }
      if (text.includes('pg_advisory_xact_lock')) {
        events.push('lock');
        return { rows: [] };
      }
      if (text.includes('from "document_creation_operations"')) {
        events.push('receipt');
        expect(params).toEqual([workspaceId, actorId, operationId]);
        return { rows: [[documentId, hash]] };
      }
      if (text.includes('from "documents"')) {
        events.push('document');
        const row: Record<string, unknown> = {
          id: documentId,
          workspace_id: workspaceId,
          title: 'Edited after create',
          parent_id: null,
          sort_order: 'a0',
          manual_sort_order: false,
          content: createEmptyDocument('block'),
          content_schema_version: 8,
          revision: 2,
          status: 'trashed',
          trashed_at: '2026-10-05T00:00:00Z',
          trash_batch_id: operationId,
          created_at: '2026-10-05T00:00:00Z',
          updated_at: '2026-10-05T00:00:00Z',
        };
        return { rows: [[...text.split(' from ')[0]!.matchAll(/"(\w+)"/g)].map(match => row[match[1]!])] };
      }
      throw new Error(`Unexpected query: ${text}`);
    },
  };
  return { events, writer: new DrizzleDocumentWriteAdapter(drizzle({ client: client as never, schema })) };
}

describe('document create replay transaction', () => {
  it('reads the scoped receipt under the lock and returns current document even after edit and trash', async () => {
    const { events, writer } = receiptProbe();
    const replay = await writer.mutateTree(
      workspaceId,
      () => {
        throw new Error('Creation mutation must not execute on replay.');
      },
      { creation },
    );
    expect(replay).toMatchObject({ id: documentId, revision: 2, status: 'trashed', title: 'Edited after create' });
    expect(events).toEqual(['begin', 'lock', 'receipt', 'document', 'commit']);
  });
  it('rejects changed requests before reading or mutating any page', async () => {
    const { events, writer } = receiptProbe('different');
    await expect(
      writer.mutateTree(
        workspaceId,
        () => {
          throw new Error('Must not execute');
        },
        { creation },
      ),
    ).rejects.toBeInstanceOf(IdempotencyConflictError);
    expect(events).toEqual(['begin', 'lock', 'receipt', 'rollback']);
  });
});
