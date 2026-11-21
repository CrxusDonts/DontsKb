import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

test('root entry is standalone, has no legacy auth routes, and uses native envelope contracts', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../../dist/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(
    source,
    /from ["']node:|\/auth\/refresh|refreshToken|workspaceId|document-previews|related-documents|document-links|organizationState/,
  );
  const directory = await mkdtemp(join(tmpdir(), 'dontskb-sdk-artifact-'));
  try {
    await cp(new URL('../../dist/index.js', import.meta.url), join(directory, 'sdk.mjs'));
    await writeFile(
      join(directory, 'consumer.mjs'),
      `
      import { createClient } from './sdk.mjs';
      import assert from 'node:assert/strict';
      const calls=[];
      const client=createClient({baseUrl:'https://java.example',fetch:async request=>{
        calls.push(new URL(request.url).pathname);
        return Response.json({code:'success',desc:'成功',data:request.url.endsWith('/login')?{token:'opaque',tokenType:'Bearer',expiresAt:'2099-01-01T00:00:00Z',user:{id:'owner',username:'alice'}}:[]});
      }});
      assert.deepEqual(await client.auth.login({username:'alice',password:'test-only'}),{id:'owner',username:'alice'});
      assert.deepEqual(await client.documents.tree(),[]);
      assert.deepEqual(calls,['/api/v1/auth/login','/api/v1/document-tree']);
    `,
    );
    assert.equal(execFileSync(process.execPath, ['consumer.mjs'], { cwd: directory, encoding: 'utf8' }), '');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('root SDK exposes the client', async () => {
  const { createClient, SdkError } = await import('../../dist/index.js');
  const client = createClient({ baseUrl: 'https://example.test' });
  assert.equal(typeof client.documents.get, 'function');
  for (const method of [
    'create',
    'list',
    'get',
    'patch',
    'addTag',
    'removeTag',
    'addEntry',
    'updateEntry',
    'deleteEntry',
    'trash',
    'restore',
    'deletePermanently',
    'refreshSnapshot',
    'reEnrich',
    'promoteToDocument',
    'listTags',
    'stats',
  ]) {
    assert.equal(typeof client.captures[method], 'function', `missing captures.${method}`);
  }
  for (const retired of [
    'previewDocument',
    'documentPreview',
    'confirmDocument',
    'batch',
    'relatedDocuments',
    'archive',
    'unarchive',
    'replaceLinks',
    'update',
  ]) {
    assert.equal(client.captures[retired], undefined, `retired captures.${retired} must not exist`);
  }
  assert.equal(typeof SdkError, 'function');
});

test('package exposes only the root entry and excludes stale build files', async () => {
  const { readFile } = await import('node:fs/promises');
  const manifest = JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(manifest.exports), ['.']);
  const stale = await mkdtemp(fileURLToPath(new URL('../../dist/pack-fixture-', import.meta.url)));
  try {
    await writeFile(join(stale, 'retired-client.js'), 'export const retired = true;');
    const packed = JSON.parse(
      execFileSync('corepack', ['pnpm', 'pack', '--dry-run', '--json'], {
        cwd: new URL('../../', import.meta.url),
        encoding: 'utf8',
      }),
    );
    const files = packed.files.map(file => file.path);
    assert.ok(files.includes('dist/index.js'));
    assert.ok(files.includes('dist/index.d.ts'));
    assert.ok(files.includes('dist/client.d.ts'));
    assert.ok(files.every(file => !file.startsWith('dist/pack-fixture-')));
  } finally {
    await rm(stale, { recursive: true, force: true });
  }
});
