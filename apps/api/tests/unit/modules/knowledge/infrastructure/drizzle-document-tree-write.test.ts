import { createEmptyDocument } from '@dontskb/editor';
import type { DocumentId, WorkspaceId } from '@dontskb/shared';
import { drizzle } from 'drizzle-orm/node-postgres';
import { describe, expect, it } from 'vitest';

import * as schema from '../../../../../src/db/schema';
import { Document, RevisionConflictError } from '../../../../../src/modules/knowledge/domain/document';
import { DrizzleDocumentWriteAdapter } from '../../../../../src/modules/knowledge/infrastructure/drizzle-document-write-adapter';

const workspaceId = '00000000-0000-4000-8000-000000000001' as WorkspaceId;
const id = '00000000-0000-4000-8000-000000000002' as DocumentId;
const now = new Date('2026-09-05T00:00:00Z');

function databaseProbe(rejectCas = false) {
  const events: string[] = [];
  let locked = false;
  const client = {
    async query(query: { text: string }, params: unknown[]) {
      const text = query.text;
      if (/^begin/.test(text) || text === 'commit' || text === 'rollback') {
        events.push(text);
      } else if (text.includes('pg_advisory_xact_lock')) {
        expect(params).toContain(workspaceId);
        locked = true;
        events.push('lock');
      } else if (text.startsWith('select "id"')) {
        events.push('read');
        expect(locked).toBe(true);
        expect(params).toEqual([workspaceId, 'active']);
        return {
          rows: [
            [
              id,
              workspaceId,
              'Fresh after lock',
              null,
              'a0',
              false,
              createEmptyDocument('block'),
              1,
              1,
              'active',
              now.toISOString(),
              now.toISOString(),
            ],
          ],
        };
      } else if (text.startsWith('update "documents"')) {
        events.push('cas');
        expect(params.slice(-3)).toEqual([id, workspaceId, 1]);
        return { rows: rejectCas ? [] : [[2]] };
      } else if (text.startsWith('select "revision"')) {
        events.push('read-revision');
        return { rows: [[3]] };
      } else if (text.startsWith('delete from "document_links"')) {
        events.push('delete-links');
      } else if (text.startsWith('delete from "document_asset_references"')) {
        events.push('delete-asset-references');
      } else if (text.startsWith('insert into "document_search"')) {
        events.push('search');
      } else {
        throw new Error(`Unexpected query: ${text}`);
      }
      return { rows: [] };
    },
  };
  return { events, db: drizzle({ client: client as never, schema }) };
}

describe('Drizzle document tree write boundary', () => {
  it('locks the workspace before reading and commits its fresh-tree plan, CAS and projections together', async () => {
    const { events, db } = databaseProbe();
    const writer = new DrizzleDocumentWriteAdapter(db);
    const result = await writer.mutateTree(workspaceId, current => {
      events.push('plan');
      expect(current[0]?.title).toBe('Fresh after lock');
      const document = Document.hydrate(current[0]!);
      document.move({ parentId: null, sortOrder: 'a1', baseRevision: 1, now });
      return {
        document: document.snapshot(),
        writes: [{ document, expectedRevision: 1 }],
      };
    });
    expect(result).toMatchObject({ id, revision: 2, sortOrder: 'a1' });
    expect(events).toEqual([
      'begin',
      'lock',
      'read',
      'plan',
      'cas',
      'delete-asset-references',
      'delete-links',
      'search',
      'commit',
    ]);
  });

  it('rolls back the tree transaction on CAS conflict before touching projections', async () => {
    const { events, db } = databaseProbe(true);
    const writer = new DrizzleDocumentWriteAdapter(db);
    await expect(
      writer.mutateTree(workspaceId, current => {
        const document = Document.hydrate(current[0]!);
        document.move({ parentId: null, sortOrder: 'a1', baseRevision: 1, now });
        return {
          document: document.snapshot(),
          writes: [{ document, expectedRevision: 1 }],
        };
      }),
    ).rejects.toBeInstanceOf(RevisionConflictError);
    expect(events).toEqual(['begin', 'lock', 'read', 'cas', 'read-revision', 'rollback']);
  });
});
