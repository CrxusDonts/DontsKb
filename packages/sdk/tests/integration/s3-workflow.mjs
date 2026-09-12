import assert from 'node:assert/strict';
import { createDontsKbClient } from '../../dist/index.js';
import { runWorkflow as runBaseWorkflow } from './workflow.mjs';
export async function runWorkflow(context) {
  const result = await runBaseWorkflow(context);
  let dropped = false;
  let conditionalDuplicates = 0;
  let puts = 0;
  let creates = 0;
  const objectFetch = async (input, init) => {
    const headers = new Headers(init?.headers);
    assert(!headers.has('authorization'));
    assert(!headers.has('cookie'));
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'error');
    if (init.method === 'PUT') {
      puts++;
      assert.equal(headers.get('if-none-match'), '*');
    }
    const response = await fetch(input, init);
    if (init.method === 'PUT' && response.status === 412) conditionalDuplicates++;
    if (init.method === 'PUT' && response.ok && !dropped) {
      dropped = true;
      await response.arrayBuffer();
      throw new TypeError('Simulated successful object response loss.');
    }
    return response;
  };
  const apiFetch = async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    if (request.method === 'POST' && new URL(request.url).pathname.endsWith('/uploads')) creates++;
    return fetch(request);
  };
  const kb = createDontsKbClient({ baseUrl: context.baseUrl, fetch: apiFetch, objectFetch, timeoutMs: 10000 });
  await kb.auth.login(context.login);
  const bytes = new Uint8Array(
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
      'base64',
    ),
  );
  const image = { filename: 'sdk-s3.png', mimeType: 'image/png', bytes };
  const asset = await kb.assets.upload(image);
  assert.deepEqual(await kb.assets.download(asset.id), bytes);
  assert(dropped);
  assert.equal(conditionalDuplicates, 1);
  assert.equal(creates, 1);
  const source = {
    filename: 'sdk.drawio',
    mimeType: 'text/plain',
    bytes: new TextEncoder().encode(
      '<mxfile><diagram name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>',
    ),
  };
  let completedUploads = 0;
  const originalFetch = objectFetch;
  // Fail precisely the preview PUT after the source upload has succeeded.
  const kb2 = createDontsKbClient({
    baseUrl: context.baseUrl,
    fetch: apiFetch,
    objectFetch: async (input, init) => {
      if (init.method === 'PUT' && completedUploads++ === 1) return new Response(null, { status: 400 });
      return originalFetch(input, init);
    },
    timeoutMs: 10000,
  });
  await kb2.auth.login(context.login);
  const resumable = kb2.assets.createDiagramUpload({ source, preview: image });
  const before = creates;
  await assert.rejects(resumable.run());
  const pair = await resumable.run();
  assert.equal(creates - before, 3, 'Successful source must be reused after a preview failure.');
  assert.deepEqual(await kb2.assets.download(pair.source.id), source.bytes);
  assert.deepEqual(await kb2.assets.download(pair.preview.id), bytes);
  await kb2.auth.logout();
  await kb.auth.logout();
  return {
    ...result,
    storageDriver: 's3',
    conditionalPutDuplicates: conditionalDuplicates,
    objectPuts: puts,
    diagramSourceReused: true,
  };
}
