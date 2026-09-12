import { createHash, randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabaseClient } from '../../../../src/db/client';
import { user } from '../../../../src/db/schema';
import { DrizzleAuthSessionRepository } from '../../../../src/modules/identity/infrastructure/drizzle-auth-session-repository';
import type { RefreshCredential } from '../../../../src/modules/identity/application/auth-ports';

const describeDatabase = process.env.TEST_DATABASE_URL ? describe : describe.skip;
describeDatabase('auth session transactions in PostgreSQL', () => {
  const client = createDatabaseClient(process.env.TEST_DATABASE_URL ?? '');
  const repository = new DrizzleAuthSessionRepository(client.db);
  const userId = randomUUID();
  const now = new Date('2026-09-06T00:00:00Z');
  beforeAll(async () => {
    await client.db.insert(user).values({ id: userId, name: 'Auth transaction test', email: `${userId}@example.test` });
  });
  afterAll(async () => {
    await client.db.delete(user).where(eq(user.id, userId));
    await client.close();
  });
  function credential(): Omit<RefreshCredential, 'sessionId'> {
    return {
      id: randomUUID(),
      digest: createHash('sha256').update(randomUUID()).digest('hex'),
      createdAt: now,
      usedAt: null,
    };
  }
  async function setup() {
    const session = {
      id: randomUUID(),
      userId,
      createdAt: now,
      expiresAt: new Date('2026-10-06T00:00:00Z'),
      revokedAt: null,
    };
    const first = { ...credential(), sessionId: session.id };
    await repository.create(session, first);
    return { session, first };
  }
  it('keeps fixed expiry and commits family revocation on consumed token reuse', async () => {
    const { session, first } = await setup();
    const next = credential();
    expect(await repository.rotate(first.digest, next, now)).toEqual({
      ...session,
      clientKind: 'web',
      clientName: null,
    });
    expect(await repository.rotate(first.digest, credential(), now)).toBeNull();
    expect(await repository.findActive(session.id, now)).toBeNull();
    expect(await repository.rotate(next.digest, credential(), now)).toBeNull();
  });
  it('serializes two concurrent refreshes and persists the loser revocation', async () => {
    const { session, first } = await setup();
    const results = await Promise.all([
      repository.rotate(first.digest, credential(), now),
      repository.rotate(first.digest, credential(), now),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await repository.findActive(session.id, now)).toBeNull();
  });
  it('cannot miss logout racing with refresh, even when logout uses a consumed token', async () => {
    const { session, first } = await setup();
    const next = credential();
    await Promise.all([repository.rotate(first.digest, next, now), repository.revoke(first.digest, now)]);
    expect(await repository.findActive(session.id, now)).toBeNull();
    expect(await repository.rotate(next.digest, credential(), now)).toBeNull();
    const second = await setup();
    await repository.rotate(second.first.digest, credential(), now);
    await repository.revoke(second.first.digest, now);
    expect(await repository.findActive(second.session.id, now)).toBeNull();
  });
  it('rejects at 30 days, and atomically rolls back a failed rotation', async () => {
    const { session, first } = await setup();
    expect(await repository.rotate(first.digest, credential(), session.expiresAt)).toBeNull();
    await expect(repository.rotate(first.digest, { ...credential(), id: first.id }, now)).rejects.toThrow();
    expect(await repository.rotate(first.digest, credential(), now)).toEqual({
      ...session,
      clientKind: 'web',
      clientName: null,
    });
  });
});
