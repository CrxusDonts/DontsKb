export type SdkErrorKind =
  | 'http'
  | 'transport'
  | 'timeout'
  | 'abort'
  | 'revision_conflict'
  | 'idempotency_conflict'
  | 'session_recovery_required'
  | 'session_required'
  | 'unknown_outcome'
  | 'invalid_input'
  | 'journal';
export class SdkError extends Error {
  readonly kind: SdkErrorKind;
  readonly status?: number;
  readonly reason?: SdkErrorKind;
  readonly code?: string;
  readonly operationIndex?: number;
  readonly blockId?: string;
  readonly issues?: unknown[];
  constructor(
    kind: SdkErrorKind,
    message: string,
    details: {
      reason?: SdkErrorKind;
      status?: number;
      code?: string;
      operationIndex?: number;
      blockId?: string;
      issues?: unknown[];
    } = {},
  ) {
    super(message);
    this.name = 'SdkError';
    this.kind = kind;
    Object.assign(this, details);
  }
}
export function httpError(status: number, input: unknown): SdkError {
  const data = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {};
  const code = typeof data.code === 'string' ? data.code : undefined;
  const kind =
    code === 'DOCUMENT_REVISION_CONFLICT' || code === 'CAPTURE_REVISION_CONFLICT'
      ? 'revision_conflict'
      : code === 'IDEMPOTENCY_CONFLICT' || code === 'CAPTURE_OPERATION_CONFLICT'
        ? 'idempotency_conflict'
        : 'http';
  return new SdkError(kind, `Request failed (HTTP ${status}).`, {
    status,
    ...(code === undefined ? {} : { code }),
    ...(typeof data.operationIndex === 'number' ? { operationIndex: data.operationIndex } : {}),
    ...(typeof data.blockId === 'string' ? { blockId: data.blockId } : {}),
    ...(Array.isArray(data.issues) ? { issues: data.issues } : {}),
  });
}
