import { CliError } from '../errors.js';
import { say, type CommandResult } from '../output.js';
import type { CommandContext } from './context.js';
import { openProfileClient } from '../client.js';
import { numberArg, requireId, stringArg } from './docs.js';
import { writeJsonAtomic } from '../files.js';
import { fileJournal } from '../journal.js';
import { readTextInput } from '../input.js';
import { commitSummary, preparedSummary, previewSummary, previewText } from '../presentation.js';
import type { ChangeResult, PreparedChange } from '@dontskb/sdk';

type EditValue = Record<string, unknown>;
const JOURNAL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function journalIdArg(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !JOURNAL_ID.test(value)) throw new CliError('usage', 'Journal id must be a UUID.');
  return value;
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
    const edits = parseEditArray(await readTextInput(intentFile, 'file'), 'file');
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
    operations = parseEditArray(await readTextInput(operationsFile!, 'operations-file'), 'operations-file');
  }

  const prepared = await client.changes.prepare({
    documentId,
    baseRevision,
    ...(title === undefined ? {} : { title }),
    operations: operations as never,
  });
  if (out !== undefined) await writeJsonAtomic(out, prepared);
  return {
    data:
      out !== undefined && !ctx.verbose
        ? preparedSummary(prepared, out)
        : { ...prepared, webUrl: preparedSummary(prepared).webUrl },
    text: `Prepared ${prepared.request.operations.length} operation(s) against revision ${prepared.request.baseRevision}.${out ? ` Written to ${out}.` : ''} Review it, then run: dontskb changes preview --file <prepared.json>`,
  };
}

export async function changesPreview(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  const prepared = client.changes.restore(unwrapPrepared(await readTextInput(stringArg(args, 'file'), 'file')));
  const result = await client.changes.preview(prepared, { signal: ctx.signal });
  return {
    data: ctx.verbose
      ? { ...result, journalId: prepared.request.idempotencyKey, webUrl: preparedSummary(prepared).webUrl }
      : previewSummary(prepared, result),
    text: previewText(prepared, result),
  };
}

async function commitOrResume(
  ctx: CommandContext,
  args: Record<string, unknown>,
  resume: boolean,
): Promise<CommandResult> {
  const journalId = journalIdArg(args._positional);
  const file = stringArg(args, 'file');
  if (resume && (journalId === undefined) === (file === undefined)) {
    throw new CliError('usage', 'Provide exactly one journal id or --file <prepared.json>.');
  }
  let prepared: PreparedChange;
  let successfulResult: ChangeResult | undefined;
  if (journalId !== undefined) {
    const entry = await fileJournal(ctx.layout.profile(ctx.profile).journal).read(journalId);
    if (!entry) throw new CliError('not_found', `Journal entry not found: ${journalId}`);
    if (entry.succeededAt && entry.result) {
      successfulResult = entry.result;
    }
    prepared = entry.prepared;
  } else {
    prepared = unwrapPrepared(await readTextInput(file, 'file')) as PreparedChange;
  }
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  prepared = client.changes.restore(prepared);
  const result =
    successfulResult ??
    (resume
      ? await client.changes.resume(prepared, { signal: ctx.signal })
      : await client.changes.commit(prepared, { signal: ctx.signal }));
  return {
    data: ctx.verbose
      ? { ...result, journalId: prepared.request.idempotencyKey, webUrl: preparedSummary(prepared).webUrl }
      : commitSummary(prepared, result),
    text: successfulResult
      ? `Change already succeeded at revision ${result.document.revision}. ${preparedSummary(prepared).webUrl}`
      : `${result.replayed ? 'Replayed previously applied change.' : 'Applied'} revision ${result.document.revision}. ${preparedSummary(prepared).webUrl}`,
  };
}

export const changesCommit = (ctx: CommandContext, args: Record<string, unknown>) => commitOrResume(ctx, args, false);
export const changesResume = (ctx: CommandContext, args: Record<string, unknown>) => commitOrResume(ctx, args, true);

export async function changesPending(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const limit = numberArg(args, 'limit') ?? 50;
  if (limit < 1 || limit > 100) throw new CliError('usage', '--limit must be between 1 and 100.');
  const items = await fileJournal(ctx.layout.profile(ctx.profile).journal).list({ outcome: 'pending', limit });
  return {
    data: { items },
    text: items.length
      ? items.map(item => `${item.journalId}  ${item.documentId}  revision ${item.baseRevision}`).join('\n')
      : 'No pending changes.',
  };
}

export async function changesShow(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const journalId = journalIdArg(requireId(args, args._positional as string | undefined))!;
  const entry = await fileJournal(ctx.layout.profile(ctx.profile).journal).read(journalId);
  if (!entry) throw new CliError('not_found', `Journal entry not found: ${journalId}`);
  const data = { journalId, outcome: entry.succeededAt ? 'succeeded' : 'pending', ...entry };
  return {
    data,
    text: `${journalId}  ${data.outcome}  document ${entry.prepared.documentId}  base revision ${entry.prepared.request.baseRevision}`,
  };
}
