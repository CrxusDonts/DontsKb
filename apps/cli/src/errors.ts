import { normalizeBaseUrl as normalizeSdkBaseUrl } from '@dontskb/sdk';

type CliErrorCode =
  | 'usage'
  | 'auth_required'
  | 'access_denied'
  | 'not_found'
  | 'conflict'
  | 'unknown_outcome'
  | 'network'
  | 'busy'
  | 'canceled'
  | 'local_io'
  | 'internal';

export class CliError extends Error {
  readonly code: CliErrorCode;
  readonly exitCode: number;
  readonly retryable: boolean;
  readonly nextAction: string | undefined;
  readonly extra: Record<string, unknown> | undefined;
  constructor(
    code: CliErrorCode,
    message: string,
    options: { retryable?: boolean; nextAction?: string; exitCode?: number; extra?: Record<string, unknown> } = {},
  ) {
    super(message);
    this.name = 'CliError';
    this.code = code;
    this.retryable = options.retryable ?? false;
    this.nextAction = options.nextAction;
    this.exitCode = options.exitCode ?? EXIT_CODES[code];
    this.extra = options.extra;
  }
}

export const EXIT_CODES: Record<CliErrorCode, number> = {
  usage: 2,
  auth_required: 3,
  access_denied: 4,
  not_found: 5,
  conflict: 6,
  unknown_outcome: 7,
  network: 8,
  busy: 8,
  canceled: 130,
  local_io: 1,
  internal: 1,
};

export function normalizeBaseUrl(value: string): string {
  try {
    return normalizeSdkBaseUrl(value);
  } catch {
    throw new CliError('usage', `Invalid server URL: ${value}`);
  }
}
