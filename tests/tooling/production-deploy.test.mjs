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
