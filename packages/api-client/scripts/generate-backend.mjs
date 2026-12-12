import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import openapiTS, { astToString } from 'openapi-typescript';

export async function syncBackendContract({ source, snapshot, types, check }) {
  // Always generate from Java, even when the client snapshot is stale.
  const bytes = await readFile(source);
  const ast = await openapiTS(bytes);
  const declarations = Buffer.from(
    `/** Generated from backend-openapi.yaml. Run backend:generate; do not edit. */\n${astToString(ast)}`,
  );
  const artifacts = [
    [snapshot, bytes],
    [types, declarations],
  ];
  if (check) {
    const stale = [];
    for (const [path, expected] of artifacts) {
      const actual = await readFile(path).catch(error => {
        if (error.code !== 'ENOENT') throw error;
      });
      if (!actual?.equals(expected)) stale.push(path);
    }
    if (stale.length) {
      throw new Error(
        `Java OpenAPI artifacts out of date: ${stale.join(', ')}. Run backend:generate (docs/development.md).`,
      );
    }
    return;
  }
  for (const [path, contents] of artifacts) await writeFile(path, contents);
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { source: { type: 'string' }, check: { type: 'boolean' } } });
  if (!values.source) throw new Error('Provide the authoritative Java OpenAPI file with --source <path>.');
  await syncBackendContract({
    source: values.source,
    snapshot: new URL('../backend-openapi.yaml', import.meta.url),
    types: new URL('../src/backend-schema.d.ts', import.meta.url),
    check: values.check,
  });
  console.log(
    values.check ? 'Java OpenAPI snapshot and types are current.' : 'Generated Java OpenAPI snapshot and types.',
  );
}
