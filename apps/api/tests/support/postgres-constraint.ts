import { DrizzleQueryError } from 'drizzle-orm';
import { expect } from 'vitest';

export async function expectPostgresConstraintViolation(
  operation: Promise<unknown>,
  constraint: string,
): Promise<void> {
  await expect(operation).rejects.toMatchObject({
    constructor: DrizzleQueryError,
    cause: { code: '23505', constraint },
  });
}
