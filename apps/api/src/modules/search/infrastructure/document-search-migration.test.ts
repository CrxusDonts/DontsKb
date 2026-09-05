import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

describe('document search migration', () => {
  it('uses strict recursive JSONPath for the document backfill', () => {
    const migration = readFileSync(
      new URL('../../../db/migrations/0005_document_search.sql', import.meta.url),
      'utf8',
    );
    const [, jsonPath] = migration.match(/jsonb_path_query\([^,]+,\s*'([^']+)'\)/) ?? [];

    expect(jsonPath).toBe('strict $.**.text');
  });
});
