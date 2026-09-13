import type { ParseArgsConfig } from 'node:util';
import { CliError } from './errors.js';

export type CommandOptionSpec = {
  type: 'string' | 'boolean';
  description?: string;
  required?: boolean;
  multiple?: boolean;
  maxItems?: number;
  integer?: boolean;
  enum?: readonly string[];
  minimum?: number;
  maximum?: number;
};

export type CommandConstraint =
  | { kind: 'exactlyOne'; options: readonly string[] }
  | { kind: 'atLeastOne'; options: readonly string[] }
  | { kind: 'atMostOne'; options: readonly string[] }
  | { kind: 'allOrNone'; options: readonly string[] }
  | {
      kind: 'exactlyOneInput';
      inputs: readonly ({ kind: 'option'; name: string } | { kind: 'positional'; name: string })[];
    };

export type CommandContract = {
  description: string;
  usage?: string;
  positionals?: string;
  options: Record<string, CommandOptionSpec>;
  constraints?: readonly CommandConstraint[];
  sideEffect?: 'none' | 'local' | 'prepare' | 'remote';
  retry?: 'safe' | 'idempotent' | 'verify-first';
  result?: Record<string, unknown>;
  diagnostic?: Record<string, unknown>;
  errorProperties?: Record<string, unknown>;
};

export type PositionalArgument = { name: string; required: boolean };

export function positionalArguments(summary?: string): PositionalArgument[] {
  if (!summary) return [];
  return Array.from(summary.matchAll(/<([^>]+)>|\[([^\]]+)]/g), match => ({
    name: (match[1] ?? match[2]!).replace(/^\.\.\./, ''),
    required: match[1] !== undefined,
  }));
}

export function parserOptions(options: CommandContract['options']): NonNullable<ParseArgsConfig['options']> {
  return Object.fromEntries(
    Object.entries(options).map(([name, option]) => [
      name,
      { type: option.type, ...(option.multiple ? { multiple: true } : {}) },
    ]),
  );
}

function present(value: unknown): boolean {
  return value !== undefined && value !== false;
}

export function validateInvocation(
  contract: CommandContract,
  values: Record<string, unknown>,
  positionals: string[],
): void {
  const declared = positionalArguments(contract.positionals);
  const minimum = declared.filter(argument => argument.required).length;
  const maximum = declared.length;
  if (positionals.length < minimum || positionals.length > maximum) {
    const expected = minimum === maximum ? `${minimum}` : `${minimum}-${maximum}`;
    throw new CliError(
      'usage',
      `Expected ${expected} positional argument${maximum === 1 ? '' : 's'}, received ${positionals.length}.`,
    );
  }
  for (const [name, option] of Object.entries(contract.options)) {
    if (option.required && !present(values[name])) throw new CliError('usage', `--${name} is required.`);
    const value = values[name];
    if (Array.isArray(value) && option.maxItems !== undefined && value.length > option.maxItems)
      throw new CliError('usage', `--${name} accepts at most ${option.maxItems} values.`);
    if (
      typeof value === 'string' &&
      option.integer &&
      (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value)))
    )
      throw new CliError('usage', `--${name} requires a positive decimal integer.`);
    if (typeof value === 'string' && option.enum && !option.enum.includes(value)) {
      throw new CliError('usage', `--${name} must be one of: ${option.enum.join(', ')}.`);
    }
    if (typeof value === 'string' && (option.minimum !== undefined || option.maximum !== undefined)) {
      const number = Number(value);
      if (
        !Number.isFinite(number) ||
        (option.minimum !== undefined && number < option.minimum) ||
        (option.maximum !== undefined && number > option.maximum)
      ) {
        const range =
          option.minimum !== undefined && option.maximum !== undefined
            ? `${option.minimum}-${option.maximum}`
            : option.minimum !== undefined
              ? `at least ${option.minimum}`
              : `at most ${option.maximum}`;
        throw new CliError('usage', `--${name} must be ${range}.`);
      }
    }
  }
  for (const constraint of contract.constraints ?? []) {
    if (constraint.kind === 'exactlyOneInput') {
      const count = constraint.inputs.filter(input => {
        if (input.kind === 'option') return present(values[input.name]);
        const index = declared.findIndex(argument => argument.name === input.name);
        return index >= 0 && positionals[index] !== undefined;
      }).length;
      if (count !== 1) {
        const names = constraint.inputs.map(input => (input.kind === 'option' ? `--${input.name}` : `<${input.name}>`));
        throw new CliError('usage', `Provide exactly one of: ${names.join(', ')}.`);
      }
      continue;
    }
    const count = constraint.options.filter(option => present(values[option])).length;
    if (constraint.kind === 'exactlyOne' && count !== 1) {
      throw new CliError(
        'usage',
        `Provide exactly one of: ${constraint.options.map(option => `--${option}`).join(', ')}.`,
      );
    }
    if (constraint.kind === 'atLeastOne' && count === 0) {
      throw new CliError(
        'usage',
        `Provide at least one of: ${constraint.options.map(option => `--${option}`).join(', ')}.`,
      );
    }
    if (constraint.kind === 'atMostOne' && count > 1) {
      throw new CliError(
        'usage',
        `Provide at most one of: ${constraint.options.map(option => `--${option}`).join(', ')}.`,
      );
    }
    if (constraint.kind === 'allOrNone' && count !== 0 && count !== constraint.options.length) {
      throw new CliError(
        'usage',
        `Provide all or none of: ${constraint.options.map(option => `--${option}`).join(', ')}.`,
      );
    }
  }
}

const OPTION_DESCRIPTIONS: Record<string, string> = {
  'base-revision': 'Document revision the operation was prepared against.',
  'block-id': 'Stable block identifier.',
  'after-block-id': 'Insert immediately after this stable block identifier.',
  'before-block-id': 'Insert immediately before this stable block identifier.',
  'parent-block-id': 'Insert inside this stable parent block identifier.',
  at: 'Insert at the start or end of the page root or selected parent.',
  file: 'Local input file path; commands that document stdin support use - explicitly.',
  out: 'Local output file path.',
  cursor: 'Opaque cursor returned by the previous page.',
  limit: 'Maximum number of items to return.',
  alignment: 'Block presentation alignment.',
  'width-percent': 'Block width as a percentage of the content column.',
  'operations-file': 'Local JSON file containing low-level document operations.',
  source: 'Local Draw.io source file path.',
  preview: 'Local PNG preview file path.',
  'source-asset-id': 'Existing immutable Draw.io source asset identifier.',
  'preview-asset-id': 'Existing immutable PNG preview asset identifier.',
};

export function optionSchema(name: string, option: CommandOptionSpec): Record<string, unknown> {
  const description = option.description ?? OPTION_DESCRIPTIONS[name];
  return {
    type: option.type,
    required: option.required ?? false,
    ...(option.multiple ? { multiple: true } : {}),
    ...(option.maxItems === undefined ? {} : { maxItems: option.maxItems }),
    ...(option.integer ? { integer: true } : {}),
    ...(description ? { description } : {}),
    ...(option.enum ? { enum: [...option.enum] } : {}),
    ...(option.minimum === undefined ? {} : { minimum: option.minimum }),
    ...(option.maximum === undefined ? {} : { maximum: option.maximum }),
  };
}
