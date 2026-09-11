import assert from 'node:assert/strict';
import { writeFile, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createDontsKbClient } from '../../dist/index.js';

export async function runWorkflow({ baseUrl, login, privateDirectory }) {
  let dropNextCommit = true;
  let successfulCommits = 0;
  const interceptedFetch = async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const response = await fetch(request);
    if (request.method === 'POST' && new URL(request.url).pathname.endsWith('/changes') && response.ok) {
      successfulCommits++;
      if (dropNextCommit) {
        dropNextCommit = false;
        await response.arrayBuffer();
        throw new TypeError('Simulated response loss after the server committed.');
      }
    }
    return response;
  };
  const kb = createDontsKbClient({ baseUrl, fetch: interceptedFetch, timeoutMs: 10_000 });
  await kb.auth.login(login);
  const bytes = new Uint8Array(
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
      'base64',
    ),
  );
  const originalAsset = await kb.assets.upload({ filename: 'sdk-original.png', mimeType: 'image/png', bytes });
  const doc = await kb.documents.create({
    title: 'SDK integration searchable document',
    contentSchemaVersion: 6,
    content: {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'sdk-paragraph' },
          content: [{ type: 'text', text: 'SDK integration original paragraph' }],
        },
        {
          type: 'assetImage',
          attrs: {
            blockId: 'sdk-image',
            assetId: originalAsset.id,
            filename: originalAsset.filename,
            mimeType: originalAsset.mimeType,
            size: originalAsset.size,
            alt: 'SDK pixel',
          },
        },
      ],
    },
  });
  assert.equal((await kb.documents.get(doc.id)).revision, 1);
  const results = await kb.search.query({ q: 'SDK integration' });
  assert(JSON.stringify(results).includes(doc.id), 'Created content should be searchable.');
  const blocks = await kb.documents.blocks(doc.id);
  assert(blocks.items.some(block => block.blockId === 'sdk-paragraph'));
  const asset = await kb.assets.upload({ filename: 'sdk-pixel.png', mimeType: 'image/png', bytes });
  assert.deepEqual(await kb.assets.download(asset.id), bytes);
  const prepared = await kb.changes.prepare({
    documentId: doc.id,
    baseRevision: doc.revision,
    operations: [
      {
        type: 'replaceBlockContent',
        blockId: 'sdk-paragraph',
        content: [{ type: 'text', text: 'SDK integration replacement paragraph' }],
      },
      { type: 'replaceImage', blockId: 'sdk-image', assetId: asset.id },
    ],
  });
  const path = resolve(privateDirectory, 'prepared-change.json');
  await writeFile(path, JSON.stringify(prepared), { mode: 0o600 });
  const preview = await kb.changes.preview(prepared);
  assert.equal(preview.preview, true);
  assert.equal((await kb.documents.get(doc.id)).revision, 1);
  const versionsBefore = await kb.documents.listVersions(doc.id);
  assert.equal(versionsBefore.items.length, 1);
  const committed = await kb.changes.commit(prepared);
  assert.equal(dropNextCommit, false);
  assert.equal(committed.document.revision, 2);
  assert.equal(committed.replayed, true);
  await kb.auth.logout();
  const recovered = createDontsKbClient({ baseUrl, fetch: interceptedFetch, timeoutMs: 10_000 });
  await recovered.auth.login(login);
  const replay = await recovered.changes.resume(JSON.parse(await readFile(path, 'utf8')));
  assert.equal(replay.replayed, true);
  assert.equal(replay.document.revision, 2);
  const final = await recovered.documents.get(doc.id);
  assert.equal(final.revision, 2);
  assert(JSON.stringify(final.content).includes(asset.id));
  assert(!JSON.stringify(final.content).includes(originalAsset.id));
  assert(JSON.stringify(final.content).includes('replacement paragraph'));
  const versions = await recovered.documents.listVersions(doc.id);
  assert.equal(versions.items.length, 3);
  await recovered.auth.logout();
  return {
    documentId: doc.id,
    assetId: asset.id,
    finalRevision: final.revision,
    successfulCommitResponses: successfulCommits,
    droppedSuccessfulResponses: 1,
    replayed: true,
    historySnapshots: versions.items.length,
    storageDriver: 'local',
  };
}
