import { ChangeJournalError, SdkError } from '@dontskb/sdk';
import { LockBusy } from './session-store.js';

export type CliErrorCode =
  | 'usage'
  | 'auth_required'
  | 'access_denied'
  | 'not_found'
  | 'conflict'
  | 'unknown_outcome'
  | 'journal'
  | 'network'
  | 'busy'
  | 'canceled'
  | 'renderer_unavailable'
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
  journal: 1,
  network: 8,
  busy: 8,
  canceled: 130,
  renderer_unavailable: 1,
  local_io: 1,
  internal: 1,
};

const LOCAL_IO_CODES = new Set(['EACCES', 'EPERM', 'EROFS', 'ENOSPC', 'EISDIR', 'ENOTDIR', 'ENOENT']);

/** Maps any thrown value onto a stable CLI error envelope. */
export function toCliError(error: unknown): CliError {
  if (error instanceof CliError) return error;
  if (error instanceof LockBusy) {
    return new CliError('busy', error.message, {
      retryable: true,
      nextAction: 'Wait for the running command to finish, or remove a stale lock if no command is running.',
    });
  }
  if (error instanceof ChangeJournalError) {
    if (error.outcome === 'succeeded' && error.result) {
      return new CliError('journal', error.message, {
        retryable: false,
        nextAction:
          'Do not resend this change. Read the document to verify the committed revision, then repair or inspect the local journal.',
        extra: {
          outcome: 'succeeded',
          receipt: {
            documentId: error.result.document.id,
            revision: error.result.document.revision,
            changedBlockIds: error.result.changedBlockIds,
            replayed: error.result.replayed,
          },
        },
      });
    }
    return new CliError('journal', error.message, {
      retryable: true,
      nextAction: 'Retry the same prepared change; the request was not sent.',
      extra: { outcome: 'not_sent' },
    });
  }
  if (error instanceof SdkError) {
    const status = error.status;
    if (error.code === 'ACCESS_DENIED')
      return new CliError('access_denied', 'The user denied the authorization request.');
    if (error.code === 'EXPIRED_TOKEN' || error.code === 'DEVICE_AUTHORIZATION_CONSUMED') {
      return new CliError('conflict', 'The authorization request is no longer pending.', {
        retryable: true,
        nextAction: 'Run: dontskb auth login',
      });
    }
    if (error.code === 'REQUEST_THROTTLED') return new CliError('busy', error.message, { retryable: true });
    if (error.kind === 'session_required' || error.kind === 'session_recovery_required') {
      return new CliError('auth_required', error.message, { nextAction: 'Run: dontskb auth login' });
    }
    if (error.kind === 'revision_conflict' || error.kind === 'idempotency_conflict') {
      return new CliError('conflict', error.message, { extra: { status } });
    }
    if (error.kind === 'unknown_outcome' || error.kind === 'journal') {
      return new CliError('unknown_outcome', error.message, { retryable: true, extra: { status } });
    }
    if (error.kind === 'transport' || error.kind === 'timeout') {
      return new CliError('network', error.message, { retryable: true });
    }
    if (error.kind === 'abort') return new CliError('canceled', error.message, { retryable: true });
    if (error.kind === 'invalid_input') return new CliError('usage', error.message);
    // Conflicts the SDK cannot name still arrive as kind 'http' 409 (AMBIGUOUS_TARGET problem
    // details, and the agent module's plain ConflictExceptions); keep the same conflict contract.
    if (error.kind === 'http' && status === 409)
      return new CliError('conflict', error.message, { extra: { status, problemCode: error.code } });
    if (error.kind === 'http' && (status === 400 || status === 422)) {
      // Server-side argument/content validation (problem details); the structured issue list travels with it.
      return new CliError('usage', error.message, {
        extra: {
          status,
          ...(error.code === undefined ? {} : { problemCode: error.code }),
          ...(error.issues === undefined ? {} : { issues: error.issues }),
        },
      });
    }
    if (status === 403)
      return new CliError('access_denied', error.message, { extra: { status, problemCode: error.code } });
    if (status === 404) return new CliError('not_found', error.message, { extra: { status, problemCode: error.code } });
    return new CliError('internal', error.message, {
      extra: { status, ...(error.code === undefined ? {} : { problemCode: error.code }), kind: error.kind },
    });
  }
  if (error instanceof Error && error.name === 'AbortError') {
    return new CliError('canceled', 'Canceled.', { retryable: true });
  }
  if (error instanceof Error) {
    const filesystemError = error as NodeJS.ErrnoException;
    if (filesystemError.code && LOCAL_IO_CODES.has(filesystemError.code)) {
      return new CliError('local_io', error.message, {
        nextAction: 'Check the path and its permissions, or choose a different output directory.',
        extra: {
          ...(typeof filesystemError.path === 'string' ? { path: filesystemError.path } : {}),
          systemCode: filesystemError.code,
        },
      });
    }
  }
  return new CliError('internal', error instanceof Error ? error.message : String(error));
}
