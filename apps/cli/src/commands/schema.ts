import type { ParsedValues } from '../cli.js';
import { type CommandContract, optionSchema, positionalArguments } from '../command-contract.js';
import { EXIT_CODES as CLI_ERROR_EXIT_CODES, CliError } from '../errors.js';
import { components, intentEdits, operations } from '../intent-schema.generated.js';
import type { CommandContext } from './context.js';

const EXIT_CODES: Record<string, number> = {
  ok: 0,
  ...CLI_ERROR_EXIT_CODES,
};

const ERROR_CODES = Object.keys(EXIT_CODES).filter(code => code !== 'ok');

const OUTPUT_CONTRACT = {
  stdout: {
    type: 'object',
    required: ['schemaVersion', 'ok', 'data'],
    properties: { schemaVersion: { const: 1 }, ok: { const: true }, data: {} },
  },
  stderr: {
    type: 'object',
    required: ['schemaVersion', 'ok', 'error'],
    properties: {
      schemaVersion: { const: 1 },
      ok: { const: false },
      error: {
        type: 'object',
        required: ['code', 'message', 'retryable'],
        properties: {
          code: { type: 'string', enum: ERROR_CODES },
          message: { type: 'string' },
          retryable: { type: 'boolean' },
          nextAction: { type: 'string' },
        },
      },
    },
  },
} as const;

/** `schema [group[.command]]` — machine-readable command and contract reference. */
export function schemaCommand(
  ctx: CommandContext,
  values: ParsedValues,
  registry: Record<string, Record<string, CommandContract>>,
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
  const flags = optionNames.map(
    option =>
      `${spec.options[option]?.required ? '' : '['}--${option}${spec.options[option]?.type === 'string' ? ' <value>' : ''}${spec.options[option]?.required ? '' : ']'}`,
  );
  const usage =
    spec.usage ??
    `dontskb ${group} ${command}${spec.positionals ? ` ${spec.positionals}` : ''}${flags.length ? ` ${flags.join(' ')}` : ''}`;
  const stderr = spec.diagnostic
    ? {
        format: 'diagnostic-json-lines-then-error-json',
        description:
          'In JSON mode, consume each compact diagnostic JSON line first (recognized by its event). On failure, parse the remaining bytes as one final error JSON object, which may span lines. Input/config failures before the diagnostic have no operationId. Success has diagnostics only on stderr and one receipt on stdout. Retry unknown outcome with the diagnostic operationId or finalError.error.operationId and exactly the same input.',
        diagnostic: spec.diagnostic,
        finalError: {
          ...OUTPUT_CONTRACT.stderr,
          properties: {
            ...OUTPUT_CONTRACT.stderr.properties,
            error: {
              ...OUTPUT_CONTRACT.stderr.properties.error,
              properties: { ...OUTPUT_CONTRACT.stderr.properties.error.properties, ...spec.errorProperties },
            },
          },
        },
      }
    : OUTPUT_CONTRACT.stderr;
  const data: Record<string, unknown> = {
    schemaVersion: 1,
    command: name,
    description: spec.description,
    positionals: spec.positionals ?? null,
    positionalArguments: positionalArguments(spec.positionals),
    options: Object.fromEntries(optionNames.map(option => [option, optionSchema(option, spec.options[option]!)])),
    constraints: spec.constraints ?? [],
    sideEffect: spec.sideEffect ?? 'none',
    retry: spec.retry ?? 'safe',
    usage,
    exitCodes: EXIT_CODES,
    output: spec.result
      ? {
          ...OUTPUT_CONTRACT,
          stderr,
          stdout: {
            ...OUTPUT_CONTRACT.stdout,
            properties: { ...OUTPUT_CONTRACT.stdout.properties, data: spec.result },
          },
        }
      : { ...OUTPUT_CONTRACT, stderr },
  };
  if (group === 'changes' && command === 'prepare') {
    data.components = components;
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
