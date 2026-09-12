import { mkdtemp, rm, readFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { main } from '../../src/cli.js';
import { writeJsonAtomic } from '../../src/files.js';

let dir: string;
let stderr: string[];
let stdout: string[];
let stderrWrite: typeof process.stderr.write;
let stdoutWrite: typeof process.stdout.write;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'kb-cli-main-'));
  stderr = [];
  stdout = [];
  stderrWrite = process.stderr.write;
  stdoutWrite = process.stdout.write;
  process.stderr.write = ((chunk: unknown) => {
    stderr.push(String(chunk));
    return true;
  }) as typeof process.stderr.write;
  process.stdout.write = ((chunk: unknown) => {
    stdout.push(String(chunk));
    return true;
  }) as typeof process.stdout.write;
});
afterEach(async () => {
  process.stderr.write = stderrWrite;
  process.stdout.write = stdoutWrite;
  vi.restoreAllMocks();
  await rm(dir, { recursive: true, force: true });
});

const lastJson = (lines: string[]): Record<string, unknown> => JSON.parse(lines.join('')) as Record<string, unknown>;

describe('cli dispatch', () => {
  it('prints version and help on stdout with exit 0', async () => {
    expect(await main(['--version'])).toBe(0);
    expect(stdout.join('')).toMatch(/^\d+\.\d+\.\d+\n$/);
    stdout.length = 0;
    expect(await main(['--help'])).toBe(0);
    expect(stdout.join('')).toContain('auth login');
  });
  it('runs config use/list and keeps profiles isolated', async () => {
    const args = ['--config-dir', dir];
    expect(await main([...args, 'config', 'use', 'work', '--server', 'https://kb.example.test/api/v1/'])).toBe(0);
    const config = JSON.parse(await readFile(join(dir, 'config.json'), 'utf8')) as {
      currentProfile: string;
      profiles: Record<string, { baseUrl?: string }>;
    };
    expect(config.currentProfile).toBe('work');
    expect(config.profiles.work?.baseUrl).toBe('https://kb.example.test/api/v1');
    stdout.length = 0;
    expect(await main([...args, 'config', 'list'])).toBe(0);
    const listed = lastJson(stdout) as {
      data: { currentProfile: string; profiles: Array<{ name: string; server: string | null; current: boolean }> };
    };
    expect(listed.data.currentProfile).toBe('work');
    expect(listed.data.profiles.find(profile => profile.name === 'work')).toMatchObject({
      server: 'https://kb.example.test/api/v1',
      current: true,
    });
  });
  it('rejects unknown commands and invalid profile names with usage exit code', async () => {
    expect(await main(['--config-dir', dir, 'docs', 'read'])).toBe(2);
    stderr.length = 0;
    expect(await main(['--config-dir', dir, '--profile', '../escape', 'auth', 'status'])).toBe(2);
    expect(lastJson(stderr).error).toMatchObject({ code: 'usage' });
  });
  it('rejects extra positional arguments instead of silently ignoring them', async () => {
    expect(
      await main([
        '--config-dir',
        dir,
        'config',
        'use',
        'work',
        'accidental-extra',
        '--server',
        'https://kb.example.test',
      ]),
    ).toBe(2);
    expect(lastJson(stderr).error).toMatchObject({ code: 'usage' });
    expect(stderr.join('')).toContain('Expected 1 positional argument');
  });
  it('reports usage when a profile has no server configured', async () => {
    expect(await main(['--config-dir', dir, 'auth', 'logout'])).toBe(0);
    expect(await main(['--config-dir', dir, '--profile', 'fresh', 'auth', 'login'])).toBe(2);
    const error = lastJson(stderr) as { error: { code: string; nextAction?: string } };
    expect(error.error.code).toBe('usage');
    expect(error.error.nextAction).toContain('--server');
  });
  it('refuses a session stored for another server and reports auth_required', async () => {
    await mkdir(join(dir, 'state', 'profiles', 'bound'), { recursive: true });
    await writeJsonAtomic(join(dir, 'config.json'), {
      version: 1,
      currentProfile: 'bound',
      profiles: { bound: { baseUrl: 'https://a.example.test' } },
    });
    await writeJsonAtomic(join(dir, 'state', 'profiles', 'bound', 'session.json'), {
      version: 1,
      origin: 'https://b.example.test',
      state: 'active',
      identity: { userId: 'u', workspaceId: 'w' },
      refreshToken: 'r',
      refreshExpiresAt: '2099-01-01T00:00:00.000Z',
    });
    expect(await main(['--config-dir', dir, 'auth', 'status'])).toBe(0);
    // The identity check never reaches the network: the store binding mismatch is refused first.
    expect(lastJson(stdout)).toMatchObject({ data: { state: 'invalid', error: 'auth_required' } });
  });
  it('never prints credentials in status output', async () => {
    await mkdir(join(dir, 'state', 'profiles', 'p'), { recursive: true });
    await writeJsonAtomic(join(dir, 'state', 'profiles', 'p', 'session.json'), {
      version: 1,
      origin: 'https://b.example.test',
      state: 'recovery_required',
    });
    expect(await main(['--config-dir', dir, '--profile', 'p', 'auth', 'status'])).toBe(0);
    expect(stdout.join('')).not.toContain('refresh');
    expect((lastJson(stdout) as { data: { state: string } }).data.state).toBe('recovery_required');
  });
  it('fails with usage on malformed global flags', async () => {
    expect(await main(['--format', 'yaml', 'config', 'list'])).toBe(2);
    expect(await main(['--timeout', '0', 'config', 'list'])).toBe(2);
  });
  it('uses text errors when inline --format=text parsing fails', async () => {
    expect(await main(['--format=text', 'config', 'use'])).toBe(2);
    expect(stderr.join('')).toMatch(/^error \[usage\]:/);
  });
});
