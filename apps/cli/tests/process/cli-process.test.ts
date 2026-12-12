import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { profilePaths } from '../../src/cli.js';
import { writeJsonAtomic } from '../../src/files.js';

const CLI = new URL('../../dist/cli.js', import.meta.url).pathname;
let dir: string;
let server: Server | undefined;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'dontskb-cli-process-'));
});
afterEach(async () => {
  server?.closeAllConnections();
  await new Promise<void>(resolve => (server ? server.close(() => resolve()) : resolve()));
  server = undefined;
  await rm(dir, { recursive: true, force: true });
});
async function start(handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>) {
  server = createServer((req, res) => {
    void handler(req, res);
  });
  await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('fixture missing');
  return `http://127.0.0.1:${address.port}`;
}
function reply(res: ServerResponse, data: unknown, status = 200) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(
    JSON.stringify({
      code: status < 400 ? 'success' : 'revision_conflict',
      desc: status < 400 ? '成功' : '修订冲突',
      data,
    }),
  );
}
async function session(origin: string) {
  const paths = profilePaths(dir, 'default');
  await writeJsonAtomic(paths.config, {
    protocol: 'java-opaque-v1',
    currentProfile: 'default',
    profiles: { default: { baseUrl: origin } },
  });
  await writeJsonAtomic(paths.session, {
    version: 1,
    protocol: 'java-opaque-v1',
    origin,
    state: 'active',
    token: 'process-private-bearer',
    tokenType: 'Bearer',
    expiresAt: '2099-01-01T00:00:00Z',
    user: { id: 'owner', username: 'alice' },
  });
}
function run(
  args: string[],
  stdin?: string,
  cancelAfterMs?: number,
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI, '--config-dir', dir, ...args], { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '',
      stderr = '';
    child.stdout.on('data', chunk => {
      stdout += String(chunk);
    });
    child.stderr.on('data', chunk => {
      stderr += String(chunk);
    });
    child.stdin.end(stdin);
    const cancel = cancelAfterMs === undefined ? undefined : setTimeout(() => child.kill('SIGINT'), cancelAfterMs);
    const guard = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('child exceeded deadline'));
    }, 20_000);
    child.on('error', reject);
    child.on('close', code => {
      clearTimeout(cancel);
      clearTimeout(guard);
      resolve({ code, stdout, stderr });
    });
  });
}
it('ships CLI help/version and leaves old config unclaimed', async () => {
  await writeJsonAtomic(join(dir, 'config.json'), {
    version: 1,
    profiles: { default: { baseUrl: 'https://legacy.example' } },
  });
  const manifest = JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8'));
  expect((await run(['--version'])).stdout.trim()).toBe(manifest.version);
  const help = await run(['--help']);
  expect(help.stdout).toContain('DontsApp CLI');
  for (const group of ['docs', 'changes', 'schema', 'captures']) expect(help.stdout).toContain(group);
  const commitHelp = await run(['changes', 'commit', '--help']);
  expect(commitHelp.stdout).toContain('dontskb changes commit --file <file>');
  expect(commitHelp.stdout).not.toContain('dontskb docs read');
  const status = await run(['auth', 'status']);
  expect(JSON.parse(status.stdout).data.state).toBe('logged_out');
  expect(await readFile(join(dir, 'config.json'), 'utf8')).toContain('legacy.example');
});
it('discovers and enables bundled Skills offline, preserves local Skills and handles concurrent installs', async () => {
  const catalog = await run(['skills', 'list']);
  const names: string[] = JSON.parse(catalog.stdout).data.map((skill: { name: string }) => skill.name);
  expect(names).toEqual([
    'dontskb-capture',
    'dontskb-documents',
    'dontskb-inbox',
    'dontskb-research',
    'dontskb-transfer',
  ]);
  expect((await run(['skills', 'show', '../cli.ts'])).code).toBe(5);
  const destination = join(dir, 'project skills');
  await mkdir(destination);
  await writeFile(join(destination, names[3]!), 'personal Skill');
  const install = ['skills', 'install', '--dir', destination];
  expect((await run([...install, '--agent', 'codex'])).code).toBe(2);
  expect((await run(['skills', 'install', '--agent', 'unknown'])).code).toBe(2);
  expect((await run(install)).code).toBe(6);
  expect(await readFile(join(destination, names[3]!), 'utf8')).toBe('personal Skill');
  expect(await readdir(destination)).toEqual([names[3]]);
  await rm(join(destination, names[3]!));
  await symlink(join(dir, 'unrelated-target'), join(destination, names[0]!));
  expect((await run(install)).code).toBe(6);
  await rm(join(destination, names[0]!));
  const attempts = await Promise.all([run(install), run(install)]);
  expect(attempts.map(result => result.code)).toEqual([0, 0]);
  expect(attempts.flatMap(result => JSON.parse(result.stdout).data.installed).sort()).toEqual(names);
  for (const name of names) {
    const shown = await run(['skills', 'show', name]);
    expect(JSON.parse(shown.stdout).data.content).toBe(await readFile(join(destination, name, 'SKILL.md'), 'utf8'));
  }
  expect(JSON.parse((await run(install)).stdout).data.installed).toEqual([]);
  expect(await readdir(dir)).toEqual(['project skills']);
});
it('real process reads opaque Bearer and sends native save exactly once with CAS', async () => {
  const calls: { path: string; auth?: string; body: unknown }[] = [];
  const origin = await start(async (req, res) => {
    let body = '';
    for await (const part of req) body += part;
    calls.push({
      path: req.url!,
      ...(req.headers.authorization ? { auth: req.headers.authorization } : {}),
      body: JSON.parse(body),
    });
    reply(res, { id: 'doc', revision: 5 });
  });
  await session(origin);
  const file = join(dir, 'content.json');
  await writeJsonAtomic(file, { schemaVersion: 4, editor: { type: 'doc', content: [] } });
  const result = await run(['docs', 'save', 'doc', '--base-revision', '4', '--title', '保存', '--file', file]);
  expect(result.code).toBe(0);
  expect(calls).toEqual([
    {
      path: '/api/v1/documents/doc',
      auth: 'Bearer process-private-bearer',
      body: { baseRevision: 4, title: '保存', content: { schemaVersion: 4, editor: { type: 'doc', content: [] } } },
    },
  ]);
  expect(result.stdout + result.stderr).not.toContain('process-private-bearer');
});
it('real process consumes stdin for idempotent captures, preserves literal text and handles conflict', async () => {
  const inputs: unknown[] = [];
  const origin = await start(async (req, res) => {
    let body = '';
    for await (const part of req) body += part;
    inputs.push(JSON.parse(body));
    reply(res, null, 409);
  });
  await session(origin);
  const operation = crypto.randomUUID();
  const result = await run(
    ['captures', 'create', '--text-file', '-', '--operation-id', operation],
    '原始 **Markdown** % _',
  );
  expect(result.code).toBe(6);
  expect(inputs).toEqual([{ clientOperationId: operation, rawText: '原始 **Markdown** % _' }]);
});
it('real device login persists only opaque credentials and prints no token/deviceCode', async () => {
  const deviceCode = 'd'.repeat(43);
  const paths: string[] = [];
  const origin = await start((req, res) => {
    paths.push(req.url!);
    expect(req.headers.authorization).toBeUndefined();
    if (req.url === '/api/v1/auth/device/authorize')
      return reply(res, {
        deviceCode,
        userCode: 'ABCD-EFGH',
        verificationUri: `${origin}/authorize-device`,
        verificationUriComplete: `${origin}/authorize-device?user_code=ABCD-EFGH`,
        expiresIn: 600,
        interval: 5,
      });
    return reply(res, {
      token: 'new-private-opaque',
      tokenType: 'Bearer',
      expiresAt: '2099-01-01T00:00:00Z',
      user: { id: 'owner', username: 'alice' },
    });
  });
  const result = await run(['auth', 'login', '--server', origin, '--no-browser']);
  expect(result.code).toBe(0);
  expect(paths).toEqual(['/api/v1/auth/device/authorize', '/api/v1/auth/device/token']);
  expect(result.stdout + result.stderr).not.toMatch(/new-private-opaque|dddddddddddd/);
  expect(result.stderr).toContain('ABCD-EFGH');
  const path = profilePaths(dir, 'default').session;
  const stored = await readFile(path, 'utf8');
  expect(stored).toContain('new-private-opaque');
  expect(stored).not.toMatch(/refreshToken|workspaceId|password/);
  expect((await stat(path)).mode & 0o777).toBe(0o600);
}, 15_000);
it('SIGINT exits device wait with 130 and never installs credentials', async () => {
  const origin = await start((req, res) =>
    reply(res, {
      deviceCode: 'd'.repeat(43),
      userCode: 'ABCD-EFGH',
      verificationUri: `${origin}/authorize-device`,
      verificationUriComplete: `${origin}/authorize-device?user_code=ABCD-EFGH`,
      expiresIn: 600,
      interval: 5,
    }),
  );
  const result = await run(['auth', 'login', '--server', origin, '--no-browser'], undefined, 800);
  expect(result.code).toBe(130);
  expect(result.stderr).not.toContain('dddddddddd');
  expect((await run(['auth', 'status'])).stdout).toContain('logged_out');
});
it('private download writes exact binary and refuses overwriting existing local output', async () => {
  const origin = await start((req, res) => {
    expect(req.url).toBe('/api/v1/assets/asset/content');
    expect(req.headers.authorization).toBe('Bearer process-private-bearer');
    res.end(Buffer.from([0, 255, 42]));
  });
  await session(origin);
  const file = join(dir, 'asset.bin');
  expect((await run(['assets', 'download', 'asset', '--out', file])).code).toBe(0);
  expect(await readFile(file)).toEqual(Buffer.from([0, 255, 42]));
  expect((await run(['assets', 'download', 'asset', '--out', file])).code).not.toBe(0);
  expect(await readFile(file)).toEqual(Buffer.from([0, 255, 42]));
});
it('SIGINT after a sent commit reports unknown and identical prepared retries replay successfully', async () => {
  const operationId = '00000000-0000-4000-8000-000000000001';
  const plan = {
    operationId,
    baseRevision: 3,
    operations: [{ type: 'replace_text', blockId: 'p', text: 'old', replacement: 'new' }],
  };
  const preview = {
    documentId: 'doc',
    operationId,
    baseRevision: 3,
    digest: 'a'.repeat(64),
    resultHash: 'b'.repeat(64),
    title: 'Title',
    changedBlockIds: ['p'],
    changedBlockCount: 1,
    truncated: false,
    warnings: [],
  };
  const commits: unknown[] = [];
  let interrupt: (() => void) | undefined;
  const origin = await start(async (req, res) => {
    if (req.url === '/api/v1/auth/me') return reply(res, { id: 'owner', username: 'alice' });
    let body = '';
    for await (const part of req) body += part;
    if (req.url?.endsWith('/edits/preview')) return reply(res, preview);
    commits.push(JSON.parse(body));
    if (commits.length === 1) {
      interrupt?.();
      return;
    }
    return reply(res, {
      documentId: 'doc',
      operationId,
      baseRevision: 3,
      revision: 4,
      resultHash: preview.resultHash,
      changedBlockIds: ['p'],
      changedBlockCount: 1,
      truncated: false,
      replayed: true,
    });
  });
  await session(origin);
  const input = join(dir, 'plan.json'),
    prepared = join(dir, 'prepared.json');
  await writeJsonAtomic(input, plan);
  expect((await run(['changes', 'prepare', 'doc', '--file', input, '--out', prepared])).code).toBe(0);
  const original = await readFile(prepared, 'utf8');
  const interrupted = await new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(process.execPath, [CLI, '--config-dir', dir, 'changes', 'commit', '--file', prepared], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '',
      stderr = '';
    child.stdout.on('data', chunk => {
      stdout += String(chunk);
    });
    child.stderr.on('data', chunk => {
      stderr += String(chunk);
    });
    interrupt = () => {
      child.kill('SIGINT');
    };
    const guard = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('commit child exceeded deadline'));
    }, 10000);
    child.on('error', reject);
    child.on('close', code => {
      clearTimeout(guard);
      resolve({ code, stdout, stderr });
    });
  });
  expect(interrupted.code).toBe(7);
  expect(JSON.parse(interrupted.stderr).error).toMatchObject({ code: 'outcome_unknown', outcome: 'unknown' });
  expect(interrupted.stdout).toBe('');
  expect(await readFile(prepared, 'utf8')).toBe(original);
  const retry = await run(['changes', 'commit', '--file', prepared]);
  expect(retry.code).toBe(0);
  expect(JSON.parse(retry.stdout).data.replayed).toBe(true);
  expect(commits).toEqual([
    { plan, digest: preview.digest },
    { plan, digest: preview.digest },
  ]);
  expect(await readFile(prepared, 'utf8')).toBe(original);
});

it('only recommends replaying a document creation when its native input can be reused', async () => {
  const content = { schemaVersion: 4, editor: { type: 'doc', content: [] } };
  const origin = await start((req, res) => {
    if (req.url?.endsWith('/markdown/preview')) return reply(res, { content, warnings: [] });
    req.socket.destroy();
  });
  await session(origin);
  const file = join(dir, 'content.json');
  await writeJsonAtomic(file, content);
  const op = crypto.randomUUID();
  const create = ['docs', 'create', '--title', 'demo', '--operation-id', op];
  for (const [args, retryable] of [
    [[...create, '--file', file], true],
    [[...create, '--markdown-file', '-'], false],
  ] as const) {
    const result = await run([...args], '# example');
    expect(result.code).toBe(7);
    expect(JSON.parse(result.stderr).error).toMatchObject({ code: 'outcome_unknown', retryable, operationId: op });
  }
});

it('sends one atomic update and distinguishes unknown append from replayable create', async () => {
  const bodies: Record<string, unknown>[] = [];
  const origin = await start(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    bodies.push(JSON.parse(Buffer.concat(chunks).toString()));
    if (req.method === 'PATCH') return reply(res, { id: 'cap', revision: 3 });
    req.socket.destroy();
  });
  await session(origin);
  expect(
    (await run(['captures', 'patch', 'cap', '--pinned', 'true', '--archived', 'false', '--base-revision', '2'])).code,
  ).toBe(0);
  expect(bodies[0]).toEqual({ pinned: true, archived: false, baseRevision: 2 });
  const unknown = await run(['captures', 'entry', 'add', 'cap', '--body', '测试']);
  expect(unknown.code).toBe(7);
  expect(JSON.parse(unknown.stderr).error).toMatchObject({ outcome: 'unknown', retryable: false });
  const create = await run(['captures', 'create', '--url', 'https://example.com']);
  expect(create.code).toBe(7);
  expect(JSON.parse(create.stderr).error).toMatchObject({
    outcome: 'unknown',
    retryable: true,
    operationId: bodies[2]?.clientOperationId,
  });
  for (const args of [
    ['captures', 'pin', 'cap'],
    ['docs', 'set-tags', 'doc'],
    ['docs', 'set-tags', 'doc', '--tag-id', 'tag', '--clear'],
    ['captures', 'patch', 'cap', '--pinned', 'true', '--pinned', 'false'],
    ['settings', 'patch'],
    ['settings', 'patch', '--theme', 'random'],
  ])
    expect((await run(args)).code).toBe(2);
  expect(bodies).toHaveLength(3);
});
