import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { findFeatureBoundaryViolations, readRelativeImports } from '../../scripts/frontend-feature-boundaries.mjs';

const entrypoints = {
  editor: ['features/editor/document-editor.tsx', 'features/editor/toolbars/format-toolbar.tsx'],
};

test('rejects private cross-feature imports, including type contracts and dynamic imports', () => {
  const imports = [
    { from: 'features/documents/document-page.tsx', target: 'features/editor/clipboard/clipboard-codec.ts' },
    { from: 'app/app.tsx', target: 'features/editor/menus/slash-items.ts', typeOnly: true },
    {
      from: 'features/captures/capture-workbench.tsx',
      target: 'features/editor/node-views/mermaid-preview.tsx',
      dynamic: true,
    },
  ];
  assert.deepEqual(findFeatureBoundaryViolations(imports, entrypoints), imports);
});

test('allows declared entrypoints and imports within the same feature', () => {
  assert.deepEqual(
    findFeatureBoundaryViolations(
      [
        { from: 'features/documents/document-page.tsx', target: 'features/editor/document-editor.tsx' },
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
  const imports = await readRelativeImports(new URL('../../apps/web/src/', import.meta.url));
  assert.deepEqual(findFeatureBoundaryViolations(imports, publicEntrypoints), []);
});

test('editor host uses workspace packages for code shared with other applications', async () => {
  const imports = await readRelativeImports(new URL('../../apps/editor-host/src/', import.meta.url));
  assert.deepEqual(
    imports.filter(entry => entry.target.startsWith('../')),
    [],
  );
});
