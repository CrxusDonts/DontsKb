import { drizzle } from 'drizzle-orm/node-postgres';
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { expectPostgresConstraintViolation } from '../../../../support/postgres-constraint';

function failedQuery(code: string, constraint: string) {
  const client = {
    query: async () => {
      throw Object.assign(new Error('duplicate key'), { code, constraint });
    },
  };
  return drizzle({ client: client as never }).execute(sql`select 1`);
}

describe('PostgreSQL rollback assertion contract', () => {
  it('recognizes the actual Drizzle wrapper and reaches an outside-transaction read after rollback', async () => {
    const events: string[] = [];
    let storedValue = 1;
    let committedValue = 1;
    const client = {
      async query({ text }: { text: string }) {
        if (text === 'begin') {
          events.push('begin');
          committedValue = storedValue;
        } else if (text.startsWith('update')) {
          events.push('update');
          storedValue = 2;
        } else if (text.startsWith('insert')) {
          events.push('constraint-error');
          throw Object.assign(new Error('duplicate key'), {
            code: '23505',
            constraint: 'document_links_unique_source_target_block',
          });
        } else if (text === 'rollback') {
          events.push('rollback');
          storedValue = committedValue;
        } else if (text.startsWith('select')) {
          events.push('outside-read');
          return { rows: [{ value: storedValue }] };
        } else {
          throw new Error(`Unexpected query: ${text}`);
        }
        return { rows: [] };
      },
    };
    const db = drizzle({ client: client as never });
    const operation = db.transaction(async transaction => {
      await transaction.execute(sql`update rollback_probe set value = 2`);
      await transaction.execute(sql`insert into rollback_probe values (2)`);
    });

    await expectPostgresConstraintViolation(operation, 'document_links_unique_source_target_block');
    expect((await db.execute(sql`select value from rollback_probe`)).rows).toEqual([{ value: 1 }]);
    expect(events).toEqual(['begin', 'update', 'constraint-error', 'rollback', 'outside-read']);
  });

  it.each([
    ['23503', 'document_links_unique_source_target_block'],
    ['23505', 'another_constraint'],
  ])('does not swallow the wrong database failure %s / %s', async (code, constraint) => {
    await expect(
      expectPostgresConstraintViolation(failedQuery(code, constraint), 'document_links_unique_source_target_block'),
    ).rejects.toThrow();
  });

  it('fails if the operation unexpectedly succeeds', async () => {
    await expect(
      expectPostgresConstraintViolation(Promise.resolve(), 'document_tags_document_id_tag_id_pk'),
    ).rejects.toThrow();
  });
});
