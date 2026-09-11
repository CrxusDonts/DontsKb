import type { CommandContext } from './context.js';
import { CliError } from '../errors.js';
import { intentEdits, operations } from '../intent-schema.generated.js';
import type { ParsedValues } from '../cli.js';

type CommandSpec = {
  description: string;
  usage?: string;
  positionals?: string;
  options: Record<string, { type?: string }>;
};

const EXIT_CODES: Record<string, number> = {
  ok: 0,
  internal_or_renderer: 1,
  usage: 2,
  auth_required: 3,
  access_denied: 4,
  not_found: 5,
  conflict: 6,
  unknown_outcome: 7,
  network_or_busy: 8,
  canceled: 130,
};

/** `schema [group[.command]]` — machine-readable command and contract reference. */
export function schemaCommand(
  ctx: CommandContext,
  values: ParsedValues,
  registry: Record<string, Record<string, CommandSpec>>,
): { data: unknown; text?: string } {
  const name = typeof values._positional === 'string' ? values._positional.trim() : '';
  if (name === '' || name === 'commands') {
    const commands = Object.entries(registry).flatMap(([group, specs]) =>
      Object.keys(specs).map(command => ({ command: `${group}.${command}`, description: specs[command]!.description })),
    );
    return {
      data: {
        schemaVersion: 1,
        commands,
        intentEdits: 'Run: dontskb schema changes.prepare',
        exitCodes: EXIT_CODES,
      },
      text: commands.map(item => `${item.command.padEnd(24)} ${item.description}`).join('\n'),
    };
  }
  const [group, command] = name.split('.');
  const spec = group !== undefined ? registry[group]?.[command ?? ''] : undefined;
  if (!spec || group === undefined || command === undefined) {
    throw new CliError('usage', `Unknown command: ${name}`, { nextAction: 'Run: dontskb schema' });
  }
  const optionNames = Object.keys(spec.options).sort();
  const flags = optionNames.map(option => `[--${option}${spec.options[option]?.type === 'string' ? ' <value>' : ''}]`);
  const usage =
    spec.usage ??
    `dontskb ${group} ${command}${spec.positionals ? ` ${spec.positionals}` : ''}${flags.length ? ` ${flags.join(' ')}` : ''}`;
  const data: Record<string, unknown> = {
    schemaVersion: 1,
    command: name,
    description: spec.description,
    positionals: spec.positionals ?? null,
    options: Object.fromEntries(optionNames.map(option => [option, { type: spec.options[option]?.type ?? 'string' }])),
    usage,
    exitCodes: EXIT_CODES,
  };
  if (group === 'changes' && command === 'prepare') {
    data.input = {
      '--file': {
        description: 'JSON array of intent edits; identities (blockId) inside new content are assigned by the server.',
        edits: intentEdits,
        authority: 'generated from the public OpenAPI contract (DocumentContentCompileDto.edits)',
      },
      '--operations-file': {
        description: 'JSON array of low-level content operations (expert alternative to --file).',
        operations,
        authority: 'generated from the public OpenAPI contract (DocumentContentCompiledDto.operations)',
      },
    };
  }
  return { data, text: `${usage}\n  ${spec.description}` };
}
