import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeJsonAtomic } from '../../src/files.js';

const CLI = new URL('../../dist/cli.js', import.meta.url).pathname;

type RunResult = { exitCode: number | null; stdout: string; stderr: string };

function run(
  args: string[],
  signal?: NodeJS.Signals,
  stdin?: string | Uint8Array,
  options: { keepStdinOpen?: boolean; signalDelayMs?: number } = {},
): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const binary = process.env.DONTKSB_CLI_BINARY;
    const child = spawn(binary ?? process.execPath, binary ? args : [CLI, ...args], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    if (options.keepStdinOpen) child.stdin.write(stdin ?? '');
    else child.stdin.end(stdin);
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', chunk => {
      stdout += String(chunk);
    });
    child.stderr.on('data', chunk => {
      stderr += String(chunk);
    });
    const signalTimer =
      signal === undefined ? undefined : setTimeout(() => child.kill(signal), options.signalDelayMs ?? 800);
    const guard = setTimeout(
      () => {
        child.kill('SIGKILL');
        reject(new Error('child did not exit within bounded deadline'));
      },
      options.keepStdinOpen ? 2_000 : 10_000,
    );
    child.on('error', error => {
      clearTimeout(guard);
      clearTimeout(signalTimer);
      reject(error);
    });
    child.on('close', exitCode => {
      clearTimeout(guard);
      clearTimeout(signalTimer);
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

  it('saves stdin bytes and returns one receipt while preview is unavailable', async () => {
    const bodies: string[] = [];
    server = await captureServer(bodies, () => false);
    await captureProfile(server.url);
    const rawText = '临时想法\n$(printf nope) `id`\n';
    const result = await run(args(['captures', 'create', '--text-file', '-']), undefined, rawText);
    expect(result.exitCode).toBe(0);
    const receipt = JSON.parse(result.stdout).data;
    expect(receipt).toMatchObject({
      captureId: CAPTURE_ID,
      previewStatus: 'unavailable',
      duplicateUrl: false,
      webUrl: `${server.url}/captures/${CAPTURE_ID}`,
    });
    expect(JSON.parse(bodies[0]!).rawText).toBe(rawText);
    expect(JSON.parse(result.stderr)).toMatchObject({
      event: 'capture_create',
      operationId: JSON.parse(bodies[0]!).clientOperationId,
    });
  });

  it('reports lost write responses as exit 7 and replays the same generated operation and body', async () => {
    const bodies: string[] = [];
    let loseResponse = true;
    server = await captureServer(bodies, () => loseResponse);
    await captureProfile(server.url);
    const input = ['captures', 'create', '--url', 'https://example.com/article', '--note', '参考'];
    const first = await run(args(input));
    expect(first.exitCode).toBe(7);
    expect(first.stdout).toBe('');
    const newline = first.stderr.indexOf('\n');
    const diagnostic = JSON.parse(first.stderr.slice(0, newline));
    const failure = JSON.parse(first.stderr.slice(newline + 1));
    expect(failure.error).toMatchObject({ code: 'unknown_outcome', operationId: diagnostic.operationId });
    expect(failure.error.nextAction).toContain('same input');
    expect(bodies.length).toBeGreaterThan(0);
    expect(new Set(bodies).size).toBe(1);
    loseResponse = false;
    const retry = await run(args([...input, '--operation-id', diagnostic.operationId]));
    expect(retry.exitCode).toBe(0);
    expect(new Set(bodies).size).toBe(1);
    expect(JSON.parse(retry.stdout).data.captureId).toBe(CAPTURE_ID);
    expect(first.stderr + retry.stderr + retry.stdout).not.toContain('fixture-access');
    expect(first.stderr + retry.stderr + retry.stdout).not.toContain('fixture-refresh');
  });

  it('interrupts capture stdin without waiting for EOF or exposing buffered text', async () => {
    const secret = 'private incomplete capture payload';
    const result = await run(args(['captures', 'create', '--text-file', '-']), 'SIGINT', secret, {
      keepStdinOpen: true,
      signalDelayMs: 300,
    });
    expect(result.exitCode).toBe(130);
    expect(result.stdout).toBe('');
    expect(JSON.parse(result.stderr).error.code).toBe('canceled');
    expect(result.stderr).not.toContain(secret);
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

const CAPTURE_ID = '00000000-0000-4000-8000-000000000001';
async function captureProfile(baseUrl: string) {
  await writeJsonAtomic(join(dir, 'config.json'), { version: 1, currentProfile: 'p', profiles: { p: { baseUrl } } });
  await writeJsonAtomic(join(dir, 'state', 'profiles', 'p', 'session.json'), {
    version: 1,
    origin: baseUrl,
    state: 'active',
    identity: { userId: 'u1', workspaceId: 'w1' },
    refreshToken: 'fixture-refresh',
    refreshExpiresAt: '2099-01-01T00:00:00.000Z',
  });
}
function captureServer(bodies: string[], drop: () => boolean): Promise<{ url: string; close: () => Promise<void> }> {
  return new Promise(resolve => {
    const http = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/api/v1/auth/refresh') {
        res.end(
          JSON.stringify({
            accessToken: 'fixture-access',
            refreshToken: 'fixture-refresh',
            expiresIn: 600,
            refreshExpiresAt: '2099-01-01T00:00:00.000Z',
          }),
        );
      } else if (req.url === '/api/v1/captures' && req.method === 'POST') {
        bodies.push(Buffer.concat(chunks).toString('utf8'));
        if (drop()) req.socket.destroy();
        else
          res.end(
            JSON.stringify({
              captureId: CAPTURE_ID,
              revision: 1,
              previewStatus: 'unavailable',
              duplicateUrl: false,
              webPath: `/captures/${CAPTURE_ID}`,
            }),
          );
      } else {
        res.statusCode = 404;
        res.end('{}');
      }
    });
    http.listen(0, '127.0.0.1', () => {
      const { port } = http.address() as { port: number };
      resolve({
        url: `http://127.0.0.1:${port}`,
        close: () =>
          new Promise(done => {
            http.closeAllConnections();
            http.close(() => done());
          }),
      });
    });
  });
}

describe('built HTML CLI', () => {
  it('uploads exact stdin bytes and resumes a lost creation with the same frozen body', async () => {
    const bodies: string[] = [];
    const uploads: Buffer[] = [];
    let drop = true;
    server = await htmlServer(bodies, uploads, () => drop);
    await captureProfile(server.url);
    const source = Buffer.from(
      '\ufeff<!doctype html><title>报告</title>\r\n<script>const literal = `$(id)`;</script>\n',
    );
    const first = await run(
      args(['html', 'create', '--file', '-', '--filename', '报告.html', '--title', 'AI 报告']),
      undefined,
      source,
    );
    const failureText = first.stderr.startsWith('{"event"')
      ? first.stderr.slice(first.stderr.indexOf('\n') + 1)
      : first.stderr;
    expect(first.exitCode, JSON.parse(failureText).error?.message).toBe(7);
    expect(uploads).toHaveLength(1);
    expect(uploads[0]?.equals(source)).toBe(true);
    const diagnostic = JSON.parse(first.stderr.slice(0, first.stderr.indexOf('\n')));
    const body = JSON.parse(bodies[0]!);
    expect(body).toMatchObject({ operationId: diagnostic.operationId, title: 'AI 报告', contentSchemaVersion: 10 });
    expect(body.content.content[0].attrs).toMatchObject({
      blockId: diagnostic.operationId,
      filename: '报告.html',
      height: 420,
      externalResources: true,
    });
    drop = false;
    const resumed = await run(args(['html', 'resume', diagnostic.operationId]));
    expect(resumed.exitCode).toBe(0);
    expect(JSON.parse(resumed.stdout).data.webUrl).toBe(`${server.url}/documents/${CAPTURE_ID}`);
    expect(new Set(bodies).size).toBe(1);
    expect(uploads).toHaveLength(1);
    expect(first.stderr + resumed.stderr + resumed.stdout).not.toContain('fixture-access');
    expect(first.stderr + resumed.stderr + resumed.stdout).not.toContain('fixture-refresh');
  });

  it.each([Buffer.from([0xff, 0xfe, 0x3c]), Buffer.from('<div>\0</div>'), Buffer.alloc(5242881, 65)])(
    'rejects invalid or oversized HTML stdin before authorization',
    async input => {
      const result = await run(args(['html', 'create', '--file', '-']), undefined, input);
      expect(result.exitCode).toBe(2);
      expect(result.stdout).toBe('');
      expect(JSON.parse(result.stderr).error.code).toBe('usage');
    },
  );

  it('cancels incomplete HTML stdin without exposing it', async () => {
    const input = '<script>private unfinished input</script>';
    const result = await run(args(['html', 'create', '--file', '-']), 'SIGINT', input, {
      keepStdinOpen: true,
      signalDelayMs: 300,
    });
    expect(result.exitCode).toBe(130);
    expect(result.stderr).not.toContain(input);
    expect(JSON.parse(result.stderr).error.code).toBe('canceled');
  });
});

function htmlServer(
  bodies: string[],
  uploads: Buffer[],
  drop: () => boolean,
): Promise<{ url: string; close: () => Promise<void> }> {
  return new Promise(resolve => {
    const http = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const raw = Buffer.concat(chunks);
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/api/v1/auth/refresh')
        res.end(
          JSON.stringify({
            accessToken: 'fixture-access',
            refreshToken: 'fixture-refresh',
            expiresIn: 600,
            refreshExpiresAt: '2099-01-01T00:00:00.000Z',
          }),
        );
      else if (req.url === '/api/v1/auth/me') res.end(JSON.stringify({ userId: 'u1', workspaceId: 'w1' }));
      else if (req.url === '/api/v1/assets/config') res.end(JSON.stringify({ directUpload: false }));
      else if (req.url === '/api/v1/assets' && req.method === 'POST') {
        const multipart = await new Response(raw, {
          headers: { 'content-type': req.headers['content-type']! },
        }).formData();
        const file = multipart.get('file') as File;
        uploads.push(Buffer.from(await file.arrayBuffer()));
        res.end(
          JSON.stringify({
            id: '00000000-0000-4000-8000-000000000099',
            filename: file.name,
            // The real API's Multer/Busboy returns the MIME essence, excluding charset parameters.
            mimeType: file.type.split(';')[0]!.trim(),
            size: file.size,
            sha256: 'a'.repeat(64),
            createdAt: '2026-01-01T00:00:00.000Z',
          }),
        );
      } else if (req.url === '/api/v1/documents' && req.method === 'POST') {
        bodies.push(raw.toString('utf8'));
        if (drop()) req.socket.destroy();
        else
          res.end(
            JSON.stringify({
              ...JSON.parse(raw.toString('utf8')),
              id: CAPTURE_ID,
              workspaceId: 'w1',
              revision: 1,
              status: 'active',
            }),
          );
      } else {
        res.statusCode = 404;
        res.end('{}');
      }
    });
    http.listen(0, '127.0.0.1', () => {
      const { port } = http.address() as { port: number };
      resolve({
        url: `http://127.0.0.1:${port}`,
        close: () =>
          new Promise(done => {
            http.closeAllConnections();
            http.close(() => done());
          }),
      });
    });
  });
}
