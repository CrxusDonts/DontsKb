import type { CliError } from './errors.js';

export type OutputFormat = 'json' | 'text';
export type CommandResult = { data: unknown; text?: string };

export function emit(format: OutputFormat, result: CommandResult): void {
  if (format === 'json') {
    process.stdout.write(`${JSON.stringify({ schemaVersion: 1, ok: true, data: result.data }, null, 2)}\n`);
    return;
  }
  process.stdout.write(`${result.text ?? JSON.stringify(result.data, null, 2)}\n`);
}

export function emitError(format: OutputFormat, error: CliError): void {
  const payload = {
    schemaVersion: 1,
    ok: false,
    error: {
      ...error.extra,
      code: error.code,
      message: error.message,
      retryable: error.retryable,
      ...(error.nextAction ? { nextAction: error.nextAction } : {}),
    },
  };
  if (format === 'json') {
    process.stderr.write(`${JSON.stringify(payload, null, 2)}\n`);
    return;
  }
  process.stderr.write(`error [${error.code}]: ${error.message}${error.nextAction ? `\n${error.nextAction}` : ''}\n`);
}

/** Progress and interactive messages never go to stdout; stdout stays one result document. */
export function say(message: string): void {
  process.stderr.write(`${message}\n`);
}
