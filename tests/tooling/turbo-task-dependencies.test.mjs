import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));

test('CLI tests build the SDK runtime they execute', () => {
  const report = JSON.parse(
    execFileSync(process.execPath, [`${root}/node_modules/turbo/bin/turbo`, 'run', 'test', '--dry=json'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }),
  );
  const cliTest = report.tasks.find(task => task.taskId === '@dontskb/cli#test');
  assert.ok(cliTest, 'expected the CLI test task in the Turbo graph');
  assert.ok(cliTest.dependencies.includes('@dontskb/sdk#build'));
});
