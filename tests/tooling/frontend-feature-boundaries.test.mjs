import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  findFeatureBoundaryViolations,
  findRuntimeImportCycle,
  readRelativeImports,
} from '../../scripts/frontend-feature-boundaries.mjs';

const entrypoints = {
  editor: ['features/editor/document-editor.tsx', 'features/editor/toolbars/format-toolbar.tsx'],
};

test('rejects private cross-feature imports, including type contracts and dynamic imports', () => {
  const imports = [
    { from: 'features/workspace/document-page.tsx', target: 'features/editor/clipboard/clipboard-codec.ts' },
    { from: 'app/app.tsx', target: 'features/editor/menus/slash-items.ts', typeOnly: true },
    {
      from: 'features/captures/capture-workbench.tsx',
      target: 'features/editor/node-views/mermaid-preview.tsx',
      dynamic: true,
    },
  ];
  assert.deepEqual(findFeatureBoundaryViolations(imports, entrypoints), imports);
});

test('features are private until they publish an entrypoint', () => {
  const external = { from: 'app/app.tsx', target: 'features/new-feature/internal.ts' };
  const internal = { from: 'features/new-feature/page.tsx', target: external.target };
  const shared = { from: internal.from, target: 'ui/button.tsx' };
  assert.deepEqual(findFeatureBoundaryViolations([external, internal, shared], entrypoints), [external]);
});

test('allows declared entrypoints and imports within the same feature', () => {
  assert.deepEqual(
    findFeatureBoundaryViolations(
      [
        { from: 'features/workspace/document-page.tsx', target: 'features/editor/document-editor.tsx' },
        { from: 'features/workspace/workspace-shell.tsx', target: 'features/editor/toolbars/format-toolbar.tsx' },
        { from: 'features/editor/document-editor.tsx', target: 'features/editor/clipboard/clipboard-codec.ts' },
      ],
      entrypoints,
    ),
    [],
  );
});

test('keeps implementation views private when consumers only need data contracts', async () => {
  const publicEntrypoints = JSON.parse(
    await readFile(new URL('../../apps/web/feature-boundaries.json', import.meta.url), 'utf8'),
  );
  const imports = [
    { from: 'features/trash/trash-browser.tsx', target: 'features/captures/listing/capture-card.tsx' },
    {
      from: 'features/workspace/workspace-shell.tsx',
      target: 'features/personal-agent/conversation/agent-conversation.tsx',
    },
  ];
  assert.deepEqual(findFeatureBoundaryViolations(imports, publicEntrypoints), imports);
});

test('distinguishes runtime cycles from type references and lazy loads', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'dontskb-boundary-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, 'a.ts'), "export { page } from './b';");
  await writeFile(
    join(directory, 'b.ts'),
    [
      "import type { Page } from './a';",
      "export { type Page } from './a';",
      "export type Alias = import('./a').Page;",
      'export const page = () => import(`./a`);',
    ].join('\n'),
  );
  const imports = await readRelativeImports(directory);
  assert.equal(imports.filter(entry => entry.target === 'a.ts').length, 4);
  assert.equal(findRuntimeImportCycle(imports), undefined);

  await writeFile(join(directory, 'b.ts'), "import './a'; export const page = 1;");
  const cycle = findRuntimeImportCycle(await readRelativeImports(directory));
  assert.equal(cycle.length, 3);
  assert.equal(cycle[0], cycle[2]);
  assert.deepEqual(new Set(cycle), new Set(['a.ts', 'b.ts']));
});

test('reports unresolved relative imports instead of silently excluding them', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'dontskb-boundary-test-'));
  try {
    await writeFile(join(directory, 'entry.ts'), "export { value } from './missing';\n");
    await assert.rejects(readRelativeImports(directory), /entry\.ts.*\.\/missing/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('current Web sources consume only declared feature entrypoints', async () => {
  const publicEntrypoints = JSON.parse(
    await readFile(new URL('../../apps/web/feature-boundaries.json', import.meta.url), 'utf8'),
  );
  const sourceRoot = new URL('../../apps/web/src/', import.meta.url);
  for (const [feature, files] of Object.entries(publicEntrypoints)) {
    for (const file of files) {
      assert.ok(file.startsWith(`features/${feature}/`), file);
      assert.ok((await stat(new URL(file, sourceRoot))).isFile(), file);
    }
  }
  const imports = await readRelativeImports(sourceRoot);
  assert.deepEqual(findFeatureBoundaryViolations(imports, publicEntrypoints), []);
  assert.deepEqual(
    imports.filter(
      ({ from, target }) => from.startsWith('features/documents/') && target.startsWith('features/workspace/'),
    ),
    [],
    'Document sessions and views must work without the workspace, including type-only and lazy imports',
  );
  assert.equal(findRuntimeImportCycle(imports), undefined);
});

test('editor host uses workspace packages for code shared with other applications', async () => {
  const imports = await readRelativeImports(new URL('../../apps/editor-host/src/', import.meta.url));
  assert.deepEqual(
    imports.filter(entry => entry.target.startsWith('../')),
    [],
  );
});
