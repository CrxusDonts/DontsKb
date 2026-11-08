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
