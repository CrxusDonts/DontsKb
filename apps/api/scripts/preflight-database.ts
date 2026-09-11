import { pathToFileURL } from 'node:url';
import { Client } from 'pg';

type Capabilities = {
  server_version_num: string;
  public_writable: boolean;
  migration_schema_writable: boolean;
  migration_ledger_writable: boolean;
  owns_tables: boolean;
  extension_ready: boolean;
};

type QueryClient = { query(sql: string): Promise<{ rows: Capabilities[] }> };
type ConnectedClient = QueryClient & { connect(): Promise<unknown>; end(): Promise<unknown> };

class PreflightError extends Error {}

// Read-only: never create an extension, schema or table during a deployment preflight.
export async function preflightDatabase(client: QueryClient, expectedMajor: string) {
  if (!['16', '17'].includes(expectedMajor)) {
    throw new PreflightError('POSTGRES_MAJOR_VERSION must be 16 or 17.');
  }
  const { rows } = await client.query(`
    SELECT current_setting('server_version_num') AS server_version_num,
      has_schema_privilege(current_user, 'public', 'USAGE')
        AND has_schema_privilege(current_user, 'public', 'CREATE') AS public_writable,
      CASE WHEN to_regnamespace('drizzle') IS NULL
        THEN has_database_privilege(current_user, current_database(), 'CREATE')
        ELSE has_schema_privilege(current_user, 'drizzle', 'USAGE')
          AND has_schema_privilege(current_user, 'drizzle', 'CREATE')
      END AS migration_schema_writable,
      CASE WHEN to_regclass('drizzle.__drizzle_migrations') IS NULL THEN true
        ELSE has_table_privilege(current_user, 'drizzle.__drizzle_migrations', 'SELECT')
          AND has_table_privilege(current_user, 'drizzle.__drizzle_migrations', 'INSERT')
      END AS migration_ledger_writable,
      NOT EXISTS (
        SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'S')
          AND NOT pg_has_role(current_user, c.relowner, 'USAGE')
          AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass
            AND d.objid = c.oid AND d.deptype = 'e')
      ) AS owns_tables,
      CASE WHEN EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm')
        THEN EXISTS (SELECT 1 FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
          WHERE e.extname = 'pg_trgm' AND n.nspname = 'public')
        ELSE has_database_privilege(current_user, current_database(), 'CREATE')
          AND EXISTS (SELECT 1 FROM pg_available_extension_versions v
            JOIN pg_available_extensions a ON a.name = v.name AND a.default_version = v.version
            WHERE v.name = 'pg_trgm' AND v.trusted)
      END AS extension_ready
  `);
  const capabilities = rows[0];
  if (!capabilities) throw new PreflightError('Database capability check returned no result.');
  const major = Math.floor(Number(capabilities.server_version_num) / 10000);
  if (major !== Number(expectedMajor)) {
    throw new PreflightError(
      'Database major differs from POSTGRES_MAJOR_VERSION; align backup clients before deploying.',
    );
  }
  if (
    !capabilities.public_writable ||
    !capabilities.migration_schema_writable ||
    !capabilities.migration_ledger_writable ||
    !capabilities.owns_tables
  ) {
    throw new PreflightError('Database role needs migration schema access and ownership of application tables.');
  }
  if (!capabilities.extension_ready) {
    throw new PreflightError('pg_trgm must be installed in public, or available for this role to create.');
  }
  return { major };
}

export async function runPreflight(
  environment: Record<string, string | undefined>,
  dependencies: {
    createClient?: (connectionString: string) => ConnectedClient;
    log?: (message: string) => void;
    error?: (message: string) => void;
  } = {},
) {
  const log = dependencies.log ?? console.log;
  const error = dependencies.error ?? console.error;
  let client: ConnectedClient | undefined;
  try {
    if (!environment.DATABASE_URL) throw new PreflightError('DATABASE_URL is required.');
    const createClient =
      dependencies.createClient ??
      (connectionString =>
        new Client({
          connectionString,
          connectionTimeoutMillis: 10_000,
          statement_timeout: 10_000,
          query_timeout: 15_000,
        }));
    client = createClient(environment.DATABASE_URL);
    await client.connect();
    const { major } = await preflightDatabase(client, environment.POSTGRES_MAJOR_VERSION ?? '17');
    log(`PostgreSQL ${major}: connection and migration prerequisites verified.`);
    return 0;
  } catch (failure) {
    // Driver errors can embed credentials, hostnames or SQL details. Print only controlled messages.
    error(
      failure instanceof PreflightError
        ? failure.message
        : 'Database preflight failed; check connectivity, TLS and database role permissions.',
    );
    return 1;
  } finally {
    await client?.end().catch(() => undefined);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await runPreflight(process.env);
}
