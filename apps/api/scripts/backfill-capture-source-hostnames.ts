import { createDatabaseClient } from '../src/db/client';
import {
  assertCaptureSourceHostnamesReady,
  backfillCaptureSourceHostnames,
} from '../src/modules/search/infrastructure/capture-source-hostname-projection';
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required.');
const client = createDatabaseClient(databaseUrl);
try {
  await backfillCaptureSourceHostnames(client.db);
  await assertCaptureSourceHostnamesReady(client.db);
  process.stdout.write('Capture source hostname upgrade verified.\n');
} catch {
  process.stderr.write(
    'Capture source hostname upgrade failed; rerun db:migrate after resolving database availability.\n',
  );
  process.exitCode = 1;
} finally {
  await client.close();
}
