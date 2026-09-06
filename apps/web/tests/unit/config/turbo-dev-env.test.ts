import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

import { expect, it } from 'vitest';

const workspaceRoot = resolve(import.meta.dirname, '../../../../..');
const expectedEnvironment = {
  APP_ORIGIN: 'http://127.0.0.1:45173',
  BETTER_AUTH_SECRET: 'turbo-dev-env-contract-secret',
  JWT_SECRET: 'turbo-dev-jwt-env-contract-at-least-32-bytes',
  DATABASE_URL: 'postgres://contract:contract@127.0.0.1:45432/contract',
  ASSET_STORAGE_PATH: '/tmp/dontskb-turbo-env-fixture/assets',
};

it('passes the README backend environment through the strict root dev task', () => {
  const output = execFileSync(
    'corepack',
    ['pnpm', 'exec', 'turbo', 'run', 'dev', '--dry=json'],
    {
      cwd: workspaceRoot,
      encoding: 'utf8',
      env: { ...process.env, ...expectedEnvironment },
    },
  );
  const report = JSON.parse(output) as {
    envMode: string;
    tasks: Array<{
      environmentVariables: {
        passthrough: string[] | null;
        specified: { passThroughEnv: string[] | null };
      };
    }>;
  };

  expect(report.envMode).toBe('strict');
  for (const task of report.tasks) {
    expect(task.environmentVariables.specified.passThroughEnv?.slice().sort()).toEqual(
      Object.keys(expectedEnvironment).sort(),
    );
    const passthrough = task.environmentVariables.passthrough ?? [];
    expect(passthrough.map((entry) => entry.slice(0, entry.indexOf('='))).sort()).toEqual(
      Object.keys(expectedEnvironment).sort(),
    );
    expect(passthrough).toEqual(
      expect.arrayContaining(Object.keys(expectedEnvironment).map((key) => expect.stringMatching(
        new RegExp(`^${key}=[a-f0-9]{64}$`),
      ))),
    );
  }
});
