import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('production Web activation verifies integrity, health, and cleanup', () => {
  execFileSync('python3', ['-m', 'unittest', 'discover', '-v', '-s', 'deploy', '-p', 'test_activate.py'], {
    stdio: 'pipe',
  });
});

test('production Web reuses the loopback Tunnel entry and permits a port override', () => {
  const compose = readFileSync(new URL('../../deploy/compose.yaml', import.meta.url), 'utf8');
  assert.ok(compose.includes('127.0.0.1:${WEB_HTTP_PORT:-80}:80'));
});

test('production deployment workflows read deployment credentials from environment secrets', () => {
  const backendWorkflow = readFileSync(new URL('../../.github/workflows/deploy-backend.yml', import.meta.url), 'utf8');
  assert.match(backendWorkflow, /^ +environment: production$/m);
  for (const name of ['HOST', 'PORT', 'USER', 'ROOT']) {
    const input = new RegExp(`^ +${name}: \\$\\{\\{ secrets\\.PRODUCTION_${name} \\}\\}$`, 'm');
    assert.ok(input.test(backendWorkflow), `deploy-backend.yml must read ${name} from a secret`);
  }

  const webWorkflow = readFileSync(new URL('../../.github/workflows/deploy-web.yml', import.meta.url), 'utf8');
  assert.match(webWorkflow, /^ +environment: production$/m);
  for (const name of ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID']) {
    const input = new RegExp(`^ +${name}: \\$\\{\\{ secrets\\.${name} \\}\\}$`, 'm');
    assert.ok(input.test(webWorkflow), `deploy-web.yml must read ${name} from a secret`);
  }
});
