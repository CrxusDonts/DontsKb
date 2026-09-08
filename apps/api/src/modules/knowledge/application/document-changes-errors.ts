export class IdempotencyConflictError extends Error {
  constructor() {
    super('The idempotency key was already used with a different request.');
    this.name = 'IdempotencyConflictError';
  }
}

export class BlockNotFoundError extends Error {
  constructor(readonly blockId: string) {
    super(`Block ${blockId} was not found.`);
    this.name = 'BlockNotFoundError';
  }
}
