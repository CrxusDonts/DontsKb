import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeJsonAtomic } from '../../src/files.js';

const CLI = new URL('../../dist/cli.js', import.meta.url).pathname;

type RunResult = { exitCode: number | null; stdout: string; stderr: string };

function run(args: string[], signal?: NodeJS.Signals): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', chunk => {
      stdout += String(chunk);
    });
    child.stderr.on('data', chunk => {
      stderr += String(chunk);
    });
    if (signal !== undefined) setTimeout(() => child.kill(signal), 800);
    const guard = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('child did not exit within 10s'));
    }, 10_000);
    child.on('error', error => {
      clearTimeout(guard);
      reject(error);
    });
    child.on('close', exitCode => {
      clearTimeout(guard);
      resolve({ exitCode, stdout, stderr });
    });
  });
}

/** A server that accepts connections and never responds. */
function hangingServer(): Promise<{ url: string; close: () => Promise<void> }> {
  return new Promise(resolve => {
    const server = createServer();
    server.on('request', () => {
      /* hold the request open */
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number };
      resolve({ url: `http://127.0.0.1:${port}`, close: () => new Promise(done => server.close(() => done())) });
    });
  });
}

import { createServer } from 'node:http';

let dir: string;
let server: { url: string; close: () => Promise<void> } | undefined;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'kb-cli-proc-'));
});
afterEach(async () => {
  await server?.close();
  server = undefined;
  await rm(dir, { recursive: true, force: true });
});

const args = (rest: string[]) => ['--config-dir', dir, ...rest];

describe('built CLI process behavior', () => {
  it('writes help to stdout and exits 0', async () => {
    const result = await run(args(['--help']));
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('DontsKb CLI');
    expect(result.stderr).toBe('');
  });

  it('keeps stdout to one JSON document and errors on stderr', async () => {
    const result = await run(args(['schema']));
    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe('');
    const parsed = JSON.parse(result.stdout) as { ok: boolean; data: { commands: unknown[] } };
    expect(parsed.ok).toBe(true);
    expect(parsed.data.commands.length).toBeGreaterThan(20);
  });

  it('exits 2 on usage errors with a JSON error document on stderr and nothing on stdout', async () => {
    const result = await run(args(['nope', 'nope']));
    expect(result.exitCode).toBe(2);
    expect(result.stdout).toBe('');
    const parsed = JSON.parse(result.stderr) as { ok: boolean; error: { code: string } };
    expect(parsed.ok).toBe(false);
    expect(parsed.error.code).toBe('usage');
  });

  it('renders text-format errors as one line on stderr', async () => {
    const result = await run(args(['--format', 'text', 'nope', 'nope']));
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toMatch(/^error \[usage\]: /);
  });

  it('exits 3 when no session exists', async () => {
    await writeJsonAtomic(join(dir, 'config.json'), {
      version: 1,
      currentProfile: 'p',
      profiles: { p: { baseUrl: 'https://kb.example.test' } },
    });
    const result = await run(args(['docs', 'get', '00000000-0000-4000-8000-000000000001']));
    expect(result.exitCode).toBe(3);
    const parsed = JSON.parse(result.stderr) as { error: { code: string } };
    expect(parsed.error.code).toBe('auth_required');
  });

  it('interrupts an in-flight request with SIGINT: exit 130 and a canceled error', async () => {
    server = await hangingServer();
    await writeJsonAtomic(join(dir, 'config.json'), {
      version: 1,
      currentProfile: 'p',
      profiles: { p: { baseUrl: server.url } },
    });
    await mkdir(join(dir, 'state', 'profiles', 'p'), { recursive: true });
    await writeFile(
      join(dir, 'state', 'profiles', 'p', 'session.json'),
      JSON.stringify({
        version: 1,
        origin: server.url,
        state: 'active',
        identity: { userId: 'u1', workspaceId: 'w1' },
        refreshToken: 'r1',
        refreshExpiresAt: '2099-01-01T00:00:00.000Z',
      }),
    );
    const result = await run(args(['docs', 'get', '00000000-0000-4000-8000-000000000001']), 'SIGINT');
    expect(result.exitCode).toBe(130);
    expect(result.stdout).toBe('');
    const parsed = JSON.parse(result.stderr) as { error: { code: string } };
    expect(parsed.error.code).toBe('canceled');
  }, 15_000);
});
