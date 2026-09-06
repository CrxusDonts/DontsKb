#!/usr/bin/env node

import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const packageScripts = new Map([
  ['integration', 'test:integration'],
  ['auth', 'test:auth'],
]);

function requiredTestDatabaseUrl(environment) {
  const databaseUrl = environment.TEST_DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('TEST_DATABASE_URL is required for database tests.');
  }
  return databaseUrl;
}

export function runDatabaseTests(arguments_ = process.argv.slice(2), environment = process.env) {
  const [suite, ...extraArguments] = arguments_;
  const packageScript = packageScripts.get(suite);
  if (packageScript === undefined) {
    throw new Error(`Unknown database test suite: ${suite ?? '(missing)'}. Expected integration or auth.`);
  }

  const databaseUrl = requiredTestDatabaseUrl(environment);
  return new Promise((resolve, reject) => {
    const child = spawn('corepack', [
      'pnpm',
      '--filter',
      '@dontskb/api',
      packageScript,
      ...extraArguments,
    ], {
      cwd: new URL('..', import.meta.url),
      env: { ...environment, DATABASE_URL: databaseUrl },
      stdio: 'inherit',
    });
    child.once('error', reject);
    child.once('exit', (code, signal) => resolve({ code: code ?? 1, signal }));
  });
}

async function main() {
  const { code, signal } = await runDatabaseTests();
  if (signal !== null) {
    process.kill(process.pid, signal);
    return;
  }
  process.exitCode = code;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}
