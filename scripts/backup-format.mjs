import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import {
  copyFile,
  lstat,
  mkdir,
  readFile,
  readdir,
  stat,
} from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';

export const FORMAT_VERSION = 1;

const MIGRATION_QUERY = `
SELECT id, hash, created_at
FROM drizzle.__drizzle_migrations
ORDER BY id
`.trim();

const DATABASE_EMPTY_QUERY = `
WITH user_namespaces AS (
  SELECT oid, nspname
  FROM pg_catalog.pg_namespace
  WHERE nspname NOT IN ('pg_catalog', 'information_schema')
    AND nspname !~ '^pg_(toast|temp)'
), user_objects AS (
  SELECT 1
  FROM user_namespaces
  WHERE nspname <> 'public'
  UNION ALL
  SELECT 1
  FROM pg_catalog.pg_class AS relation
  JOIN user_namespaces AS namespace ON namespace.oid = relation.relnamespace
  WHERE relation.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
  UNION ALL
  SELECT 1
  FROM pg_catalog.pg_type AS type
  JOIN user_namespaces AS namespace ON namespace.oid = type.typnamespace
  UNION ALL
  SELECT 1
  FROM pg_catalog.pg_proc AS function
  JOIN user_namespaces AS namespace ON namespace.oid = function.pronamespace
)
SELECT CASE WHEN EXISTS (SELECT 1 FROM user_objects) THEN 'nonempty' ELSE 'empty' END
`.trim();

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function redact(value, sensitiveValues) {
  let result = value.replaceAll(/(postgres(?:ql)?:\/\/[^:\s/@]+:)[^@\s/]+@/giu, '$1[redacted]@');
  for (const secret of sensitiveValues) {
    if (secret) result = result.replaceAll(secret, '[redacted]');
  }
  return result;
}

export function parseDirectoryArgument(arguments_, option) {
  let value;
  for (let index = 0; index < arguments_.length; index += 1) {
    const argument = arguments_[index];
    if (argument !== option) {
      throw new Error(`Unexpected argument: ${argument}`);
    }
    if (value !== undefined) {
      throw new Error(`${option} may be specified only once.`);
    }
    value = arguments_[index + 1];
    if (value === undefined || value.startsWith('--')) {
      throw new Error(`${option} requires a directory value.`);
    }
    index += 1;
  }
  if (value === undefined) {
    throw new Error(`${option} is required.`);
  }
  return path.resolve(value);
}

export function postgresEnvironment(databaseUrl, baseEnvironment = process.env) {
  let parsed;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new Error('The PostgreSQL connection URL is invalid.');
  }
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || !parsed.hostname || !parsed.pathname.slice(1)) {
    throw new Error('The PostgreSQL connection URL must name a host and database.');
  }

  const environment = { ...baseEnvironment };
  delete environment.DATABASE_URL;
  delete environment.RESTORE_DATABASE_URL;
  environment.PGHOST = parsed.hostname;
  environment.PGPORT = parsed.port || '5432';
  environment.PGUSER = decodeURIComponent(parsed.username);
  environment.PGDATABASE = decodeURIComponent(parsed.pathname.slice(1));
  if (parsed.password) environment.PGPASSWORD = decodeURIComponent(parsed.password);

  for (const [urlName, environmentName] of [
    ['sslmode', 'PGSSLMODE'],
    ['sslcert', 'PGSSLCERT'],
    ['sslkey', 'PGSSLKEY'],
    ['sslrootcert', 'PGSSLROOTCERT'],
  ]) {
    const setting = parsed.searchParams.get(urlName);
    if (setting !== null) environment[environmentName] = setting;
  }

  return {
    databaseName: environment.PGDATABASE,
    environment,
    sensitiveValues: [parsed.password ? decodeURIComponent(parsed.password) : ''],
  };
}

export function runProcess(command, arguments_, options = {}) {
  const { env = process.env, sensitiveValues = [] } = options;
  return new Promise((resolve, reject) => {
    const child = spawn(command, arguments_, {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.once('error', (error) => {
      reject(new Error(`Could not start ${path.basename(command)}: ${redact(error.message, sensitiveValues)}`));
    });
    child.once('close', (code, signal) => {
      if (code === 0) {
        resolve({ stdout, stderr });
        return;
      }
      const detail = redact(stderr.trim() || stdout.trim() || 'no diagnostic output', sensitiveValues);
      const status = signal ? `signal ${signal}` : `exit code ${code}`;
      reject(new Error(`${path.basename(command)} failed with ${status}: ${detail}`));
    });
  });
}

function postgresExecutable(name, pgBinDirectory) {
  return pgBinDirectory ? path.join(pgBinDirectory, name) : name;
}

async function queryPostgres({ databaseUrl, pgBinDirectory, query }) {
  const connection = postgresEnvironment(databaseUrl);
  return runProcess(postgresExecutable('psql', pgBinDirectory), [
    '--no-psqlrc',
    '--no-align',
    '--tuples-only',
    '--field-separator',
    '\t',
    '--command',
    query,
  ], {
    env: connection.environment,
    sensitiveValues: connection.sensitiveValues,
  });
}

export async function readMigrationLedger({ databaseUrl, pgBinDirectory }) {
  const { stdout } = await queryPostgres({ databaseUrl, pgBinDirectory, query: MIGRATION_QUERY });
  return stdout.trim().split('\n').filter(Boolean).map((line) => {
    const [rawId, hash, rawCreatedAt] = line.split('\t');
    const id = Number(rawId);
    const createdAt = Number(rawCreatedAt);
    if (!Number.isInteger(id) || !hash || !Number.isSafeInteger(createdAt)) {
      throw new Error('The PostgreSQL migration ledger returned an invalid row.');
    }
    return { id, hash, createdAt };
  });
}

export async function assertDatabaseEmpty({ databaseUrl, pgBinDirectory }) {
  const { stdout } = await queryPostgres({ databaseUrl, pgBinDirectory, query: DATABASE_EMPTY_QUERY });
  if (stdout.trim() !== 'empty') {
    throw new Error('The restore database must be empty; existing user data will not be overwritten.');
  }
}

export async function assertAssetDestinationEmpty(directory) {
  let metadata;
  try {
    metadata = await lstat(directory);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  if (!metadata.isDirectory() || metadata.isSymbolicLink()) {
    throw new Error('The restore asset destination must be an empty directory.');
  }
  if ((await readdir(directory)).length !== 0) {
    throw new Error('The restore asset destination must be empty; existing files will not be overwritten.');
  }
}

export async function hashFile(filePath) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) hash.update(chunk);
  return hash.digest('hex');
}

async function listRegularFiles(rootDirectory, relativeDirectory = '') {
  const absoluteDirectory = path.join(rootDirectory, relativeDirectory);
  let entries;
  try {
    entries = await readdir(absoluteDirectory, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error(`Missing backup directory: ${relativeDirectory || '.'}`);
    throw error;
  }

  const files = [];
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name, 'en'))) {
    const relativePath = path.posix.join(relativeDirectory.split(path.sep).join(path.posix.sep), entry.name);
    const absolutePath = path.join(rootDirectory, ...relativePath.split('/'));
    const metadata = await lstat(absolutePath);
    if (metadata.isSymbolicLink()) throw new Error(`Symbolic links are not supported in backups: ${relativePath}`);
    if (metadata.isDirectory()) {
      files.push(...await listRegularFiles(rootDirectory, relativePath));
    } else if (metadata.isFile()) {
      files.push(relativePath);
    } else {
      throw new Error(`Unsupported file type in backup: ${relativePath}`);
    }
  }
  return files;
}

async function describeFile(rootDirectory, relativePath) {
  const absolutePath = path.join(rootDirectory, ...relativePath.split('/'));
  const metadata = await stat(absolutePath);
  return {
    path: relativePath,
    size: metadata.size,
    sha256: await hashFile(absolutePath),
  };
}

export async function createManifest({ rootDirectory, createdAt = new Date(), migrations }) {
  const files = [
    ...await listRegularFiles(rootDirectory, 'assets'),
    'database.dump',
  ].sort((left, right) => left.localeCompare(right, 'en'));
  return {
    formatVersion: FORMAT_VERSION,
    createdAt: createdAt.toISOString(),
    migrations,
    files: await Promise.all(files.map((relativePath) => describeFile(rootDirectory, relativePath))),
  };
}

function validateRelativePath(relativePath) {
  if (
    typeof relativePath !== 'string'
    || relativePath.length === 0
    || relativePath.includes('\\')
    || path.posix.isAbsolute(relativePath)
    || path.posix.normalize(relativePath) !== relativePath
    || relativePath === '.'
    || (!relativePath.startsWith('assets/') && relativePath !== 'database.dump')
  ) {
    throw new Error(`Unsafe backup path in manifest: ${String(relativePath)}`);
  }
}

function validateManifest(manifest) {
  if (!isPlainObject(manifest)) throw new Error('Backup manifest must be a JSON object.');
  if (manifest.formatVersion !== FORMAT_VERSION) {
    throw new Error(`Unsupported backup format version: ${String(manifest.formatVersion)}`);
  }
  if (typeof manifest.createdAt !== 'string' || Number.isNaN(Date.parse(manifest.createdAt))) {
    throw new Error('Backup manifest has an invalid creation timestamp.');
  }
  if (!Array.isArray(manifest.migrations) || !manifest.migrations.every((migration) => (
    isPlainObject(migration)
    && Number.isInteger(migration.id)
    && typeof migration.hash === 'string'
    && migration.hash.length > 0
    && Number.isSafeInteger(migration.createdAt)
  ))) {
    throw new Error('Backup manifest has an invalid migration ledger.');
  }
  if (!Array.isArray(manifest.files) || manifest.files.length === 0) {
    throw new Error('Backup manifest must list its files.');
  }

  const paths = new Set();
  for (const file of manifest.files) {
    if (!isPlainObject(file)) throw new Error('Backup manifest has an invalid file entry.');
    validateRelativePath(file.path);
    if (paths.has(file.path)) throw new Error(`Duplicate backup path in manifest: ${file.path}`);
    paths.add(file.path);
    if (!Number.isSafeInteger(file.size) || file.size < 0 || !/^[a-f0-9]{64}$/u.test(file.sha256)) {
      throw new Error(`Backup manifest has invalid size or checksum metadata for ${file.path}.`);
    }
  }
  if (!paths.has('database.dump')) throw new Error('Backup manifest is missing database.dump.');
  return paths;
}

export async function verifyBackup(rootDirectory) {
  let manifest;
  try {
    manifest = JSON.parse(await readFile(path.join(rootDirectory, 'manifest.json'), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('Missing backup manifest.json.');
    if (error instanceof SyntaxError) throw new Error('Backup manifest.json is not valid JSON.');
    throw error;
  }
  const listedPaths = validateManifest(manifest);

  for (const file of manifest.files) {
    const absolutePath = path.join(rootDirectory, ...file.path.split('/'));
    let metadata;
    try {
      metadata = await lstat(absolutePath);
    } catch (error) {
      if (error.code === 'ENOENT') throw new Error(`Missing backup file: ${file.path}`);
      throw error;
    }
    if (!metadata.isFile() || metadata.isSymbolicLink()) {
      throw new Error(`Backup entry is not a regular file: ${file.path}`);
    }
    if (metadata.size !== file.size) throw new Error(`Size mismatch for backup file: ${file.path}`);
    if (await hashFile(absolutePath) !== file.sha256) {
      throw new Error(`Checksum mismatch for backup file: ${file.path}`);
    }
  }

  const actualPaths = new Set([...await listRegularFiles(rootDirectory, 'assets'), 'database.dump']);
  for (const actualPath of actualPaths) {
    if (!listedPaths.has(actualPath)) throw new Error(`Backup file is not listed in manifest: ${actualPath}`);
  }
  return manifest;
}

export async function copyRegularFiles(sourceDirectory, destinationDirectory) {
  await mkdir(destinationDirectory, { recursive: true });
  for (const relativePath of await listRegularFiles(sourceDirectory)) {
    const destinationPath = path.join(destinationDirectory, ...relativePath.split('/'));
    await mkdir(path.dirname(destinationPath), { recursive: true });
    await copyFile(path.join(sourceDirectory, ...relativePath.split('/')), destinationPath);
  }
}

export function pgTool(name, pgBinDirectory) {
  return postgresExecutable(name, pgBinDirectory);
}
