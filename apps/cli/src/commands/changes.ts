import { readFile } from 'node:fs/promises';
import { CliError } from '../errors.js';
import { say, type CommandResult } from '../output.js';
import type { CommandContext } from './context.js';
import { openProfileClient } from '../client.js';
import { numberArg, requireId, stringArg } from './docs.js';
import { writeJsonAtomic } from '../files.js';

type EditValue = Record<string, unknown>;

async function readInputFile(value: string | undefined, flag: string): Promise<string> {
  if (value === undefined) throw new CliError('usage', `--${flag} is required.`);
  if (value === '-') return readStdin();
  try {
    return await readFile(value, 'utf8');
  } catch {
    throw new CliError('usage', `Cannot read ${value}.`);
  }
}

function readStdin(): Promise<string> {
  return new Promise((resolve, reject) => {
    let text = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', chunk => {
      text += chunk;
    });
    process.stdin.on('end', () => resolve(text));
    process.stdin.on('error', reject);
  });
}

/** Accepts either a bare PreparedChange or the CLI's own {schemaVersion, ok, data} envelope. */
function unwrapPrepared(raw: string): unknown {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new CliError('usage', 'Input is not valid JSON.');
  }
  if (
    parsed &&
    typeof parsed === 'object' &&
    !Array.isArray(parsed) &&
    (parsed as Record<string, unknown>).ok === true &&
    'data' in parsed
  ) {
    return (parsed as { data: unknown }).data;
  }
  return parsed;
}

function parseEditArray(raw: string, flag: string): EditValue[] {
  const parsed = unwrapPrepared(raw);
  if (!Array.isArray(parsed)) throw new CliError('usage', `--${flag} must contain a JSON array.`);
  return parsed as EditValue[];
}

export async function changesPrepare(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const documentId = requireId(args, args._positional as string | undefined);
  const baseRevision = numberArg(args, 'base-revision');
  if (baseRevision === undefined) throw new CliError('usage', '--base-revision is required.');
  const intentFile = stringArg(args, 'file');
  const operationsFile = stringArg(args, 'operations-file');
  if ((intentFile === undefined) === (operationsFile === undefined)) {
    throw new CliError(
      'usage',
      'Provide exactly one of --file (intent edits) or --operations-file (low-level operations).',
    );
  }
  const title = stringArg(args, 'title');
  const out = stringArg(args, 'out');
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });

  let operations: EditValue[];
  if (intentFile !== undefined) {
    const edits = parseEditArray(await readInputFile(intentFile, 'file'), 'file');
    const compiled = await client.documents.compile(
      documentId,
      {
        baseRevision,
        ...(title === undefined ? {} : { title }),
        edits: edits as never,
      },
      { signal: ctx.signal },
    );
    operations = compiled.operations as EditValue[];
    if (compiled.warnings.length > 0) say(`Compile warnings: ${JSON.stringify(compiled.warnings)}`);
    if (title !== undefined && compiled.title !== null)
      say(`Compiled against revision ${compiled.baseRevision}; title "${compiled.title}" replaces the current one.`);
  } else {
    operations = parseEditArray(await readInputFile(operationsFile!, 'operations-file'), 'operations-file');
  }

  const prepared = await client.changes.prepare({
    documentId,
    baseRevision,
    ...(title === undefined ? {} : { title }),
    operations: operations as never,
  });
  if (out !== undefined) await writeJsonAtomic(out, prepared);
  return {
    data: prepared,
    text: `Prepared ${prepared.request.operations.length} operation(s) against revision ${prepared.request.baseRevision}.${out ? ` Written to ${out}.` : ''} Review it, then run: dontskb changes preview --file <prepared.json>`,
  };
}

export async function changesPreview(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  const prepared = unwrapPrepared(await readInputFile(stringArg(args, 'file'), 'file'));
  const result = await client.changes.preview(prepared, { signal: ctx.signal });
  return { data: result, text: 'Preview complete. Nothing was written.' };
}

async function commitOrResume(
  ctx: CommandContext,
  args: Record<string, unknown>,
  resume: boolean,
): Promise<CommandResult> {
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  const prepared = unwrapPrepared(await readInputFile(stringArg(args, 'file'), 'file'));
  const result = resume
    ? await client.changes.resume(prepared, { signal: ctx.signal })
    : await client.changes.commit(prepared, { signal: ctx.signal });
  return {
    data: result,
    text: `${result.replayed ? 'Replayed previously applied change.' : 'Applied'} revision ${result.document.revision}.`,
  };
}

export const changesCommit = (ctx: CommandContext, args: Record<string, unknown>) => commitOrResume(ctx, args, false);
export const changesResume = (ctx: CommandContext, args: Record<string, unknown>) => commitOrResume(ctx, args, true);
