import { createDatabaseClient } from '../src/db/client';
import { rebuildDocumentLinks } from '../src/modules/knowledge/infrastructure/document-link-projection';
import { resolveAuthOrigin } from '../src/platform/configuration/app-origin';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required.');
const origin = resolveAuthOrigin({ nodeEnv: process.env.NODE_ENV, appOrigin: process.env.APP_ORIGIN });
const client = createDatabaseClient(databaseUrl);
try {
  const count = await rebuildDocumentLinks(client.db, origin);
  process.stdout.write(`Rebuilt document link indexes for ${count} documents.\n`);
} finally {
  await client.close();
}
