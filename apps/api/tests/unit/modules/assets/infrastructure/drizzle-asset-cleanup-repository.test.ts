import { drizzle } from 'drizzle-orm/node-postgres';
import { expect, it } from 'vitest';
import * as schema from '../../../../../src/db/schema';
import { DrizzleAssetCleanupRepository } from '../../../../../src/modules/assets/infrastructure/drizzle-asset-cleanup-repository';

it('selects a bounded orphan batch using indexed projections without fetching any retained body', async () => {
  const queries: { text: string; values?: unknown[] }[] = [];
  const client = {
    async query(query: { text: string; values?: unknown[] }, values?: unknown[]) {
      queries.push({ text: query.text, ...(values === undefined ? {} : { values }) });
      return { rows: query.text.startsWith('select distinct') ? [['00000000-0000-4000-8000-000000000001']] : [] };
    },
  };
  const db = drizzle({ client: client as never, schema });
  expect(await new DrizzleAssetCleanupRepository(db).run(new Date('2020-01-01'), 17, false, async () => {})).toEqual({
    candidates: 0,
    deleted: 0,
    failed: 0,
    blocked: 0,
  });
  const emitted = queries.map(query => query.text).join('\n');
  expect(emitted).not.toMatch(/"content"|"response"/);
  const candidate = queries.find(query => query.text.includes('for update'))!;
  expect(candidate.text).toContain('not exists');
  expect(candidate.text).toContain('document_version_asset_references');
  expect(candidate.text).toContain('document_change_asset_references');
  expect(candidate.text).toContain('capture_asset_references');
  expect(candidate.text).toContain('agent_asset_references');
  expect(candidate.text).toContain('limit');
  expect(candidate.values).toContain(17);
});
