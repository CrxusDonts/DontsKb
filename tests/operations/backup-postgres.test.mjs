import assert from 'node:assert/strict';
import test from 'node:test';

import {
  assertDatabaseEmpty,
  pgTool,
  postgresEnvironment,
  runProcess,
} from '../../scripts/backup-format.mjs';

const databaseUrl = process.env.BACKUP_TEST_DATABASE_URL;
const pgBinDirectory = process.env.PG_BIN_DIR;
const testWithDatabase = databaseUrl ? test : test.skip;

async function execute(sql) {
  const connection = postgresEnvironment(databaseUrl);
  await runProcess(pgTool('psql', pgBinDirectory), [
    '--no-psqlrc',
    '--no-align',
    '--tuples-only',
    '--command',
    sql,
  ], {
    env: connection.environment,
    sensitiveValues: connection.sensitiveValues,
  });
}

testWithDatabase('refuses a database containing only a user-defined enum', async () => {
  await assert.doesNotReject(assertDatabaseEmpty({ databaseUrl, pgBinDirectory }));
  await execute("CREATE TYPE public.dontskb_restore_guard_status AS ENUM ('ready')");
  await assert.rejects(
    assertDatabaseEmpty({ databaseUrl, pgBinDirectory }),
    /empty/i,
  );
});
