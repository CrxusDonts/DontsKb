import { SdkError } from '@dontskb/sdk';
import { CliError, EXIT_CODES } from './errors.js';
import { LockBusy } from './session-store.js';

export interface CommandRecovery {
  operationId: string;
  nextAction: string;
  replayable: boolean;
}

export function resolveCliFailure(
  error: unknown,
  uploadRecovery?: { assetId: string; nextAction: string },
  recovery?: CommandRecovery,
): { exitCode: number; payload: Record<string, unknown> } {
  if (error instanceof CliError) {
    return {
      exitCode: error.exitCode,
      payload: {
        code: error.code,
        ...(error.retryable ? { retryable: true } : {}),
        ...(error.nextAction ? { nextAction: error.nextAction } : {}),
        ...(error.extra ?? {}),
        message: error.message,
      },
    };
  }
  if (error instanceof LockBusy) {
    return {
      exitCode: EXIT_CODES.busy,
      payload: { code: 'busy', message: error.message },
    };
  }
  if (error instanceof SdkError) {
    const unknown = error.kind === 'unknown_outcome';
    const status = error.status;
    const nextAction =
      uploadRecovery?.nextAction ??
      recovery?.nextAction ??
      error.recovery?.nextAction ??
      '请求已发送，结果未知。先查询目标的当前状态，核实原操作是否生效。';
    const exitCode = unknown
      ? 7
      : status === 401 || error.kind === 'session_required'
        ? 3
        : status === 403
          ? 4
          : status === 404
            ? 5
            : status === 400 || status === 422 || error.kind === 'invalid_input'
              ? 2
              : status === 409 || error.kind === 'revision_conflict' || error.kind === 'idempotency_conflict'
                ? 6
                : error.kind === 'abort'
                  ? 130
                  : 8;
    return {
      exitCode,
      payload: {
        code: unknown ? 'outcome_unknown' : (error.code ?? error.kind),
        ...(unknown
          ? {
              outcome: 'unknown',
              retryable: (error.recovery?.retryable ?? false) && !!(uploadRecovery || recovery?.replayable),
              nextAction,
              ...(recovery ? { operationId: recovery.operationId } : {}),
            }
          : {}),
        ...(error.kind === 'revision_conflict' ? { nextAction: '读取目标的当前修订，核对变更后重新准备操作。' } : {}),
        ...(error.kind === 'idempotency_conflict'
          ? { nextAction: '核对原操作号对应的输入。重试原操作时保持输入完全一致。' }
          : {}),
        ...(uploadRecovery ?? {}),
        message: unknown ? '提交结果未知。' : error.message,
      },
    };
  }
  const localIo =
    error instanceof Error && 'code' in error && typeof error.code === 'string' && /^E[A-Z]+$/.test(error.code);
  if (localIo) {
    return { exitCode: 1, payload: { code: 'local_io', message: '本地操作失败。' } };
  }
  const parseArgsError =
    error instanceof Error &&
    'code' in error &&
    typeof error.code === 'string' &&
    error.code.startsWith('ERR_PARSE_ARGS');
  return {
    exitCode: 2,
    payload: {
      code: 'usage',
      message: error instanceof Error && (!('code' in error) || parseArgsError) ? error.message : '本地操作失败。',
    },
  };
}
