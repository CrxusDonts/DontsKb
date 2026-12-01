export type SdkErrorKind =
  | 'http'
  | 'transport'
  | 'timeout'
  | 'abort'
  | 'revision_conflict'
  | 'idempotency_conflict'
  | 'session_required'
  | 'unknown_outcome'
  | 'invalid_input';
type WriteRecovery = Readonly<{ retryable: boolean; nextAction: string }>;
export class SdkError extends Error {
  readonly kind: SdkErrorKind;
  readonly status?: number;
  readonly code?: string;
  readonly recovery?: WriteRecovery;
  constructor(
    kind: SdkErrorKind,
    message: string,
    details: {
      status?: number;
      code?: string;
      recovery?: WriteRecovery;
    } = {},
  ) {
    super(message);
    this.name = 'SdkError';
    this.kind = kind;
    Object.assign(this, details);
  }
}
