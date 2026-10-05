import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { main } from '../../src/cli.js';
import { writeJsonAtomic } from '../../src/files.js';

let dir: string;
let stderr: string[];
let stdout: string[];
let stderrWrite: typeof process.stderr.write;
let stdoutWrite: typeof process.stdout.write;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'kb-cli-schema-'));
  stderr = [];
  stdout = [];
  stderrWrite = process.stderr.write;
  stdoutWrite = process.stdout.write;
  process.stderr.write = ((chunk: unknown) => {
    stderr.push(String(chunk));
    return true;
  }) as typeof process.stderr.write;
  process.stdout.write = ((chunk: unknown) => {
    stdout.push(String(chunk));
    return true;
  }) as typeof process.stdout.write;
  await writeJsonAtomic(join(dir, 'config.json'), {
    version: 1,
    currentProfile: 'p',
    profiles: { p: { baseUrl: 'https://kb.example.test' } },
  });
});
afterEach(async () => {
  process.stderr.write = stderrWrite;
  process.stdout.write = stdoutWrite;
  vi.restoreAllMocks();
  await rm(dir, { recursive: true, force: true });
});

const args = (rest: string[]) => ['--config-dir', dir, ...rest];
const lastJson = (): Record<string, unknown> => JSON.parse(stdout.join('')) as Record<string, unknown>;

describe('schema command', () => {
  it('lists every command with descriptions and exit codes', async () => {
    expect(await main(args(['schema']))).toBe(0);
    const data = lastJson().data as {
      commands: { command: string; description: string }[];
      exitCodes: Record<string, number>;
    };
    const names = data.commands.map(item => item.command);
    expect(names).toContain('changes.prepare');
    expect(names).toContain('images.insert');
    expect(names).toContain('diagrams.render');
    expect(names).toContain('schema.get');
    expect(data.exitCodes.conflict).toBe(6);
    expect(data.exitCodes.journal).toBe(1);
    expect(data.exitCodes.renderer_unavailable).toBe(1);
    expect(data.exitCodes.canceled).toBe(130);
  });

  it('prints the changes.prepare intent and operation schemas from the public contract', async () => {
    expect(await main(args(['schema', 'changes.prepare']))).toBe(0);
    const data = lastJson().data as {
      positionals: string;
      positionalArguments: Array<{ name: string; required: boolean }>;
      options: Record<string, { type: string; required?: boolean }>;
      constraints: Array<{ kind: string; options: string[] }>;
      sideEffect: string;
      retry: string;
      components: { schemas: Record<string, unknown> };
      output: { stdout: { required: string[] }; stderr: { required: string[] } };
      usage: string;
      input: {
        '--file': { edits: { properties: { type: { enum: string[] } } }[]; authority: string };
        '--operations-file': { operations: { properties: { type: { enum: string[] } } }[] };
      };
    };
    expect(data.positionals).toBe('<documentId>');
    expect(data.positionalArguments).toEqual([{ name: 'documentId', required: true }]);
    expect(data.usage).toContain('changes prepare <documentId>');
    expect(data.options['base-revision']).toMatchObject({ type: 'string', required: true, minimum: 1 });
    expect(data.options['base-revision']).toMatchObject({ description: expect.stringContaining('revision') });
    expect(data.constraints).toContainEqual({ kind: 'exactlyOne', options: ['file', 'operations-file'] });
    expect(data.sideEffect).toBe('prepare');
    expect(data.retry).toBe('safe');
    expect(data.components.schemas.ContentBlockDto).toBeDefined();
    expect(data.output.stdout.required).toEqual(['schemaVersion', 'ok', 'data']);
    expect(data.output.stderr.required).toEqual(['schemaVersion', 'ok', 'error']);
    const editTypes = data.input['--file'].edits.map(edit => edit.properties.type.enum?.[0]);
    expect(editTypes).toEqual(
      expect.arrayContaining(['insert', 'replace', 'replace_text', 'delete', 'move', 'set_image', 'set_diagram']),
    );
    const operationTypes = data.input['--operations-file'].operations.map(
      operation => operation.properties.type.enum?.[0],
    );
    expect(operationTypes).toContain('insertBlocks');
    expect(operationTypes).toContain('replaceDiagram');
    expect(data.input['--file'].authority).toMatch(/OpenAPI contract/);
  });

  it('reflects usage and options for arbitrary commands', async () => {
    expect(await main(args(['schema', 'images.insert']))).toBe(0);
    const data = lastJson().data as { positionals: string; options: Record<string, { type: string }>; usage: string };
    expect(data.positionals).toBe('<documentId>');
    expect(data.options['width-percent']).toMatchObject({ type: 'string', minimum: 20, maximum: 100 });
    expect(data.options.alignment).toMatchObject({ enum: ['left', 'center', 'right'] });
    expect(data.usage).toContain('[--alt <value>]');
    stdout.length = 0;
    expect(await main(args(['schema', 'diagrams.render']))).toBe(0);
    expect((lastJson().data as { options: Record<string, unknown> }).options['timeout-ms']).toBeDefined();
  });

  it('documents atomic Markdown page creation and stdin support', async () => {
    expect(await main(args(['schema', 'docs.create']))).toBe(0);
    const data = lastJson().data as { options: Record<string, { description?: string }>; usage: string };
    expect(data.options['markdown-file']?.description).toContain('Use - for stdin');
    expect(data.usage).toContain('--markdown-file');
  });

  it('describes alternatives that mix positional arguments and options', async () => {
    expect(await main(args(['schema', 'changes.resume']))).toBe(0);
    const data = lastJson().data as { constraints: unknown[]; usage: string };
    expect(data.constraints).toContainEqual({
      kind: 'exactlyOneInput',
      inputs: [
        { kind: 'positional', name: 'journalId' },
        { kind: 'option', name: 'file' },
      ],
    });
    expect(data.usage).toContain('<journalId> |');
  });

  it('describes captures create receipts, repeated assets and safe retry constraints', async () => {
    expect(await main(args(['schema', 'captures.create']))).toBe(0);
    const data = lastJson().data as {
      options: Record<string, unknown>;
      constraints: unknown[];
      retry: string;
      output: { stdout: { properties: { data: { required: string[] } } } };
      exitCodes: Record<string, number>;
    };
    expect(data.options['asset-id']).toMatchObject({ multiple: true, maxItems: 20 });
    expect(data.options['text-file']).toMatchObject({ description: expect.stringContaining('stdin') });
    expect(data.constraints).toContainEqual({ kind: 'exactlyOne', options: ['url', 'text-file'] });
    expect(data.retry).toBe('idempotent');
    expect(data.output.stdout.properties.data.required).toEqual(
      expect.arrayContaining(['captureId', 'previewStatus', 'duplicateUrl', 'webUrl']),
    );
    expect(data.exitCodes.unknown_outcome).toBe(7);
  });

  it('explains capture stderr framing and both sources of the retry operation ID', async () => {
    expect(await main(args(['schema', 'captures.create']))).toBe(0);
    const data = lastJson().data as {
      output: {
        stderr: {
          format: string;
          description: string;
          diagnostic: { required: string[]; properties: Record<string, unknown> };
          finalError: { properties: { error: { properties: Record<string, unknown> } } };
        };
      };
    };
    expect(data.output.stderr.format).toBe('diagnostic-json-lines-then-error-json');
    expect(data.output.stderr.description).toContain('remaining bytes');
    expect(data.output.stderr.diagnostic.required).toEqual(['event', 'operationId']);
    expect(data.output.stderr.diagnostic.properties.event).toEqual({ const: 'capture_create' });
    expect(data.output.stderr.diagnostic.properties.operationId).toMatchObject({ type: 'string', format: 'uuid' });
    expect(data.output.stderr.finalError.properties.error.properties.operationId).toMatchObject({
      type: 'string',
      format: 'uuid',
    });
  });

  it.each(['list', 'get', 'update', 'trash', 'restore'])('publishes the captures.%s contract', async command => {
    expect(await main(args(['schema', `captures.${command}`]))).toBe(0);
    const data = lastJson().data as { command: string; options: Record<string, unknown>; constraints: unknown[] };
    expect(data.command).toBe(`captures.${command}`);
    if (['update', 'trash', 'restore'].includes(command))
      expect(data.options['base-revision']).toMatchObject({ required: true, integer: true, minimum: 1 });
    if (command === 'update')
      expect(data.constraints).toContainEqual({ kind: 'atLeastOne', options: ['title', 'note'] });
  });

  it('rejects unknown commands with the usage exit code', async () => {
    expect(await main(args(['schema', 'nope.nope']))).toBe(2);
    const error = JSON.parse(stderr.join('')) as { error: { code: string } };
    expect(error.error.code).toBe('usage');
  });

  it('stays in sync with the OpenAPI contract the generated slice came from', async () => {
    const contract = JSON.parse(
      await readFile(new URL('../../../../packages/api-client/openapi.json', import.meta.url), 'utf8'),
    ) as {
      components: {
        schemas: {
          DocumentContentCompileDto: { properties: { edits: { items: { oneOf: unknown[] } } } };
          DocumentContentCompiledDto: { properties: { operations: { items: { oneOf: unknown[] } } } };
        };
      };
    };
    const { intentEdits, operations } = await import('../../src/intent-schema.generated.js');
    expect(intentEdits).toEqual(contract.components.schemas.DocumentContentCompileDto.properties.edits.items.oneOf);
    expect(operations).toEqual(
      contract.components.schemas.DocumentContentCompiledDto.properties.operations.items.oneOf,
    );
  });
});

it('documents HTML input limits, opt-in display changes, and frozen recovery', async () => {
  expect(await main(args(['schema', 'html.insert']))).toBe(0);
  const data = lastJson().data as { options: Record<string, unknown>; sideEffect: string; constraints: unknown[] };
  expect(data.options.file).toMatchObject({ description: expect.stringContaining('stdin') });
  expect(data.options.height).toMatchObject({ minimum: 280, maximum: 960, integer: true });
  expect(data.options['external-resources']).toMatchObject({ enum: ['on', 'off'] });
  expect(data.sideEffect).toBe('prepare');
  expect(data.constraints).toContainEqual({
    kind: 'atLeastOne',
    options: ['after-block-id', 'before-block-id', 'parent-block-id', 'at'],
  });
  stdout.length = 0;
  expect(await main(args(['schema', 'html.resume']))).toBe(0);
  expect(lastJson().data).toMatchObject({ retry: 'idempotent', description: expect.stringContaining('frozen') });
});
