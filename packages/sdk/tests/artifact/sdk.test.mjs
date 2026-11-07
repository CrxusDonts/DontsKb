import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('built SDK runs in independent Node without workspace runtime dependencies', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'dontskb-sdk-artifact-'));
  try {
    await cp(new URL('../../dist/index.js', import.meta.url), join(directory, 'sdk.mjs'));
    await writeFile(
      join(directory, 'consumer.mjs'),
      `
      import { createDontsKbClient, htmlBlock, SdkError } from './sdk.mjs';
      import assert from 'node:assert/strict';
      assert.equal(htmlBlock({asset:{id:'11111111-1111-4111-8111-111111111111',filename:'report.html',mimeType:'text/html',size:100,sha256:'0'.repeat(64),createdAt:'2026-01-01T00:00:00.000Z'},title:'Report'}).attrs.externalResources, true);
      const calls = [];
      const kb = createDontsKbClient({baseUrl:'https://kb.example', fetch: async input => {
        const path = new URL(typeof input === 'string' ? input : input.url).pathname;
        calls.push(path);
        if (path.endsWith('/login')) return Response.json({accessToken:'test-access', refreshToken:'test-refresh', tokenType:'Bearer', expiresIn:900, refreshExpiresAt:new Date(Date.now()+86400000).toISOString()});
        if (path.endsWith('/me')) return Response.json({userId:'user',workspaceId:'workspace'});
        if (path.endsWith('/captures') && input.method === 'POST') return Response.json({captureId:'11111111-1111-4111-8111-111111111111',revision:1,previewStatus:'pending',duplicateUrl:false,webPath:'/captures/11111111-1111-4111-8111-111111111111'});
        if (path.endsWith('/captures')) return Response.json({items:[],nextCursor:null});
        return Response.json({items:[]});
      }});
      await kb.auth.login({email:'artifact@example.test',password:'test-only'});
      assert.deepEqual(await kb.documents.tree(), {items:[]});
      const prepared = await kb.changes.prepare({documentId:'11111111-1111-4111-8111-111111111111',baseRevision:1,title:'Artifact',operations:[]});
      assert.equal(kb.changes.restore(JSON.parse(JSON.stringify(prepared))).digest, prepared.digest);
      const capture = await kb.captures.create({clientOperationId:'22222222-2222-4222-8222-222222222222',rawText:'稍后阅读',source:'cli'});
      assert.equal(capture.webPath, '/captures/11111111-1111-4111-8111-111111111111');
      assert.deepEqual(await kb.captures.list({limit:20,source:'cli'}), {items:[],nextCursor:null});
      await assert.rejects(kb.documents.tree({signal:AbortSignal.abort()}), {kind:'abort'});
      await new Promise(resolve => setTimeout(resolve, 5));
      assert.equal(calls.length, 5);
      assert.throws(() => createDontsKbClient({baseUrl:'https://user:secret@kb.example'}), SdkError);
    `,
    );
    assert.equal(execFileSync(process.execPath, ['consumer.mjs'], { cwd: directory, encoding: 'utf8' }), '');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('browser capture entry imports without Node-only modules', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../../dist/browser.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from ["']node:/);
  const { createCaptureClient } = await import('../../dist/browser.js');
  const client = createCaptureClient({ baseUrl: 'https://kb.example' });
  assert.equal(typeof client.auth.device.pollOnce, 'function');
  assert.equal(typeof client.captures.create, 'function');
});

test('Java entry is standalone, has no legacy auth routes, and uses native envelope contracts', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../../dist/java.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from ["']node:|\/auth\/refresh|refreshToken|workspaceId/);
  const directory = await mkdtemp(join(tmpdir(), 'dontskb-java-sdk-artifact-'));
  try {
    await cp(new URL('../../dist/java.js', import.meta.url), join(directory, 'sdk.mjs'));
    await writeFile(
      join(directory, 'consumer.mjs'),
      `
      import { createJavaClient } from './sdk.mjs';
      import assert from 'node:assert/strict';
      const calls=[];
      const client=createJavaClient({baseUrl:'https://java.example',fetch:async request=>{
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
