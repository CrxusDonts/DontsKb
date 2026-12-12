import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { syncBackendContract } from '../../packages/api-client/scripts/generate-backend.mjs';

test('contract verification detects missing and stale artifacts without repairing either file', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dontskb-contract-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const source = join(dir, 'openapi.yaml');
  const snapshot = join(dir, 'backend-openapi.yaml');
  const types = join(dir, 'backend-schema.d.ts');
  const files = { source, snapshot, types };
  const verify = () => syncBackendContract({ ...files, check: true });
  await writeFile(source, 'openapi: 3.1.0\ninfo: { title: Test, version: "1" }\npaths: {}\n');
  await assert.rejects(verify(), /backend-openapi.yaml.*backend-schema.d.ts/);
  await assert.rejects(readFile(snapshot), { code: 'ENOENT' });
  await assert.rejects(readFile(types), { code: 'ENOENT' });

  await syncBackendContract({ ...files, check: false });
  await verify();
  const generated = await readFile(types);
  await writeFile(snapshot, '# stale');
  await assert.rejects(verify(), /backend-openapi.yaml/);
  assert.equal(await readFile(snapshot, 'utf8'), '# stale');
  assert.deepEqual(await readFile(types), generated);

  await writeFile(snapshot, await readFile(source));
  await writeFile(types, '// stale');
  await assert.rejects(verify(), /backend-schema.d.ts/);
  assert.equal(await readFile(types, 'utf8'), '// stale');
});
