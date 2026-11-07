import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import openapiTS, { astToString } from 'openapi-typescript';

const sourceIndex = process.argv.indexOf('--source');
if (sourceIndex === -1 || !process.argv[sourceIndex + 1]) {
  throw new Error('Provide the authoritative Java OpenAPI file with --source <path>.');
}
const source = resolve(process.argv[sourceIndex + 1]);
const snapshot = new URL('../backend-openapi.yaml', import.meta.url);
const types = new URL('../src/backend-schema.d.ts', import.meta.url);
const bytes = await readFile(source);
// Resolve and validate the authoritative file before changing either generated artifact.
const ast = await openapiTS(bytes);
const generatedTypes = astToString(ast);
await writeFile(snapshot, bytes);
await writeFile(
  types,
  `/** Generated from backend-openapi.yaml. Run backend:generate; do not edit. */\n${generatedTypes}`,
);
console.log(`Generated Java contract types from ${fileURLToPath(snapshot)}.`);
