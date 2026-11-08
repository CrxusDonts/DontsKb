import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { checkDocuments } from '../../scripts/check-docs.mjs';

test('checks repository links while ignoring remote links, anchors and fenced examples', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dontskb-doc-links-'));
  try {
    await mkdir(join(root, 'docs'));
    await writeFile(join(root, 'guide.md'), '# Guide');
    await writeFile(
      join(root, 'docs', 'index.md'),
      '[guide](../guide.md#anchor)\n[remote](https://example.test/)\n```md\n[example](missing.md)\n```\n[missing](gone.md)\n[outside](../../outside.md)\n',
    );
    const errors = await checkDocuments(root, ['docs/index.md']);
    assert.equal(errors.length, 2);
    assert.match(errors[0], /gone.md/);
    assert.match(errors[1], /outside repository/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
