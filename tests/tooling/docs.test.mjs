import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { checkDocuments } from '../../scripts/check-docs.mjs';

test('checks repository links while ignoring remote links and fenced examples', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dontskb-doc-links-'));
  try {
    await mkdir(join(root, 'docs'));
    await writeFile(join(root, 'guide.md'), '# Guide\n## Anchor');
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

test('checks local and cross-file anchors including Chinese headings, duplicate IDs and HTML anchors', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dontskb-doc-anchors-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, 'guide.md'), '## 写入 `API`？\n## 写入 API\n<a id="api"></a>\n~~~\n# fake\n~~~');
  await writeFile(
    join(root, 'index.md'),
    [
      '# Start',
      '[same](#start) [id](guide.md#api) [encoded](guide.md#%E5%86%99%E5%85%A5-api) [duplicate](guide.md#写入-api-1)',
      '[renamed](guide.md#fake) [local](#old) [bad](guide.md#%zz)',
      '[source](source.ts#L42) `[literal](fake.md)`',
    ].join('\n'),
  );
  await writeFile(join(root, 'source.ts'), '');
  assert.deepEqual(await checkDocuments(root, ['index.md']), [
    'index.md:3: missing anchor: guide.md#fake',
    'index.md:3: missing anchor: #old',
    'index.md:3: malformed target: guide.md#%zz',
  ]);
});

test('checks README picture variants and HTML links without fetching external resources', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dontskb-doc-assets-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, 'photo.png'), '');
  await writeFile(
    join(root, 'README.md'),
    [
      '<picture><source srcset="photo.png 1x, missing.png 2x"><img src="/photo.png"></picture>',
      '<a href="gone.md"><img alt="screen" src="light.png"></a>',
      '<img src="https://example.test/img.jpg"> <img src="data:image/svg+xml;base64,AA">',
      '```html\n<img src="example.png">\n```',
    ].join('\n'),
  );
  assert.deepEqual(await checkDocuments(root, ['README.md']), [
    'README.md:1: missing target: missing.png',
    'README.md:2: missing target: gone.md',
    'README.md:2: missing target: light.png',
  ]);
});
