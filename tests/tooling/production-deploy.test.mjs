import { execFileSync } from 'node:child_process';
import test from 'node:test';

test('production Web activation verifies integrity, health, and cleanup', () => {
  execFileSync('python3', ['-m', 'unittest', 'discover', '-v', '-s', 'deploy', '-p', 'test_activate.py'], {
    stdio: 'pipe',
  });
});
