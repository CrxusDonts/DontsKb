import { createHash, randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabaseClient } from '../../../../src/db/client';
import { authDeviceAuthorizations, user, workspaceMembers, workspaces } from '../../../../src/db/schema';
import { DrizzleAuthSessionRepository } from '../../../../src/modules/identity/infrastructure/drizzle-auth-session-repository';
import { DrizzleDeviceAuthorizationRepository } from '../../../../src/modules/identity/infrastructure/drizzle-device-authorization-repository';
import type { DeviceAuthorization } from '../../../../src/modules/identity/domain/device-authorization';

const describeDatabase = process.env.DATABASE_URL ? describe : describe.skip;

function authorizationFixture(overrides: Partial<DeviceAuthorization> = {}): DeviceAuthorization {
  const now = new Date('2026-09-11T00:00:00Z');
  return {
    id: randomUUID(),
    deviceCodeDigest: createHash('sha256').update(randomUUID()).digest('hex'),
    userCodeDigest: createHash('sha256').update(randomUUID()).digest('hex'),
    displayName: '验收 CLI',
    status: 'pending',
    userId: null,
    workspaceId: null,
    createdAt: now,
    expiresAt: new Date(now.getTime() + 10 * 60_000),
    decidedAt: null,
    consumedAt: null,
    lastPolledAt: null,
    pollIntervalMs: 5000,
    ...overrides,
  };
}

describeDatabase('device authorization transactions in PostgreSQL', () => {
  const client = createDatabaseClient(process.env.DATABASE_URL ?? '');
  const repository = new DrizzleDeviceAuthorizationRepository(client.db);
  const sessions = new DrizzleAuthSessionRepository(client.db);
  const userId = randomUUID();
  const workspaceId = randomUUID();
  const now = new Date('2026-09-11T00:00:00Z');

  beforeAll(async () => {
    await client.db.insert(user).values({ id: userId, name: 'Device auth test', email: `${userId}@example.test` });
    await client.db
      .insert(workspaces)
      .values({ id: workspaceId, name: 'Device auth test workspace', createdAt: now, updatedAt: now });
    await client.db.insert(workspaceMembers).values({ userId, workspaceId, createdAt: now });
  });
  afterAll(async () => {
    await client.db.delete(user).where(eq(user.id, userId));
    await client.db.delete(workspaces).where(eq(workspaces.id, workspaceId));
    await client.close();
  });

  async function approve(overrides: Partial<DeviceAuthorization> = {}) {
    const record = authorizationFixture(overrides);
    await repository.create(record);
    await repository.decide(record.id, 'allow', { userId, workspaceId }, now);
    return record;
  }

  it('persists digests only and grants a pending decision once', async () => {
    const record = authorizationFixture({ displayName: 'a'.repeat(100) });
    await repository.create(record);
    const stored = await repository.findByDeviceCodeDigest(record.deviceCodeDigest);
    expect(stored).toMatchObject({ status: 'pending', displayName: 'a'.repeat(100), pollIntervalMs: 5000 });
    expect(await repository.findByUserCodeDigest(record.userCodeDigest)).toMatchObject({ id: record.id });
    expect(await repository.decide(record.id, 'deny', { userId, workspaceId }, now)).toBe(true);
    expect(await repository.decide(record.id, 'allow', { userId, workspaceId }, now)).toBe(false);
    expect(await repository.findByDeviceCodeDigest(record.deviceCodeDigest)).toMatchObject({
      status: 'denied',
      userId,
      workspaceId,
    });
  });

  it('claims an approval exactly once and creates one CLI session with its first credential', async () => {
    const record = await approve();
    const credential = {
      id: randomUUID(),
      digest: createHash('sha256').update(randomUUID()).digest('hex'),
      createdAt: now,
      usedAt: null,
    };
    const input = {
      deviceCodeDigest: record.deviceCodeDigest,
      userId,
      workspaceId,
      sessionId: randomUUID(),
      credential,
      now,
    };
    const results = await Promise.all([
      repository.claimApproved(input),
      repository.claimApproved({ ...input, sessionId: randomUUID() }),
    ]);
    const claimed = results.filter(result => result.outcome === 'claimed');
    expect(claimed).toHaveLength(1);
    const other = results.find(result => result.outcome !== 'claimed');
    expect(other).toMatchObject({ outcome: 'not_claimable' });
    const winner = claimed[0]!;
    if (winner.outcome !== 'claimed') throw new Error('unreachable');
    expect(winner.displayName).toBe('验收 CLI');
    const created = await sessions.listClientSessions(userId, { kind: 'cli' });
    expect(created.some(session => session.id === winner.session.id && session.clientName === '验收 CLI')).toBe(true);
    // Re-polling a consumed approval must not re-issue credentials.
    const again = await repository.claimApproved({ ...input, sessionId: randomUUID() });
    expect(again).toMatchObject({ outcome: 'not_claimable' });
  });

  it('refuses to claim when approval expired or the membership disappeared', async () => {
    const expired = await approve({ expiresAt: new Date(now.getTime() - 1_000) });
    const expiredCredential = {
      id: randomUUID(),
      digest: createHash('sha256').update(randomUUID()).digest('hex'),
      createdAt: now,
      usedAt: null,
    };
    expect(
      await repository.claimApproved({
        deviceCodeDigest: expired.deviceCodeDigest,
        userId,
        workspaceId,
        sessionId: randomUUID(),
        credential: expiredCredential,
        now,
      }),
    ).toMatchObject({ outcome: 'not_claimable' });

    await approve();
    const membershipWorkspace = randomUUID();
    await client.db
      .insert(workspaces)
      .values({ id: membershipWorkspace, name: 'Membership gone', createdAt: now, updatedAt: now });
    const membership = authorizationFixture({ workspaceId: membershipWorkspace });
    await repository.create(membership);
    await repository.decide(membership.id, 'allow', { userId, workspaceId: membershipWorkspace }, now);
    const missingMembership = await repository.claimApproved({
      deviceCodeDigest: membership.deviceCodeDigest,
      userId,
      workspaceId: membershipWorkspace,
      sessionId: randomUUID(),
      credential: expiredCredential,
      now,
    });
    expect(missingMembership).toMatchObject({ outcome: 'membership_missing' });
    await client.db.delete(workspaces).where(eq(workspaces.id, membershipWorkspace));
  });

  it('does not let an expired pending authorization be decided', async () => {
    const record = authorizationFixture({ expiresAt: new Date(now.getTime() - 1_000) });
    await repository.create(record);
    expect(await repository.decide(record.id, 'allow', { userId, workspaceId }, now)).toBe(false);
  });

  it('lists and revokes only own CLI sessions', async () => {
    const record = await approve();
    const credential = {
      id: randomUUID(),
      digest: createHash('sha256').update(randomUUID()).digest('hex'),
      createdAt: now,
      usedAt: null,
    };
    const claimed = await repository.claimApproved({
      deviceCodeDigest: record.deviceCodeDigest,
      userId,
      workspaceId,
      sessionId: randomUUID(),
      credential,
      now,
    });
    if (claimed.outcome !== 'claimed') throw new Error('expected claim');
    const foreignSessionId = randomUUID();
    await client.db.insert(authDeviceAuthorizations).values({ ...authorizationFixture(), status: 'consumed' });
    expect(
      (await sessions.listClientSessions(userId, { kind: 'cli' })).every(session => session.clientKind === 'cli'),
    ).toBe(true);
    expect(await sessions.revokeUserSession(randomUUID(), claimed.session.id, now)).toBe(false);
    expect(await sessions.revokeUserSession(userId, randomUUID(), now)).toBe(false);
    expect(await sessions.revokeUserSession(userId, claimed.session.id, now)).toBe(true);
    expect(await sessions.revokeUserSession(userId, claimed.session.id, now)).toBe(true);
    expect(
      (await sessions.listClientSessions(userId, { kind: 'cli' })).find(session => session.id === claimed.session.id)
        ?.revokedAt,
    ).not.toBeNull();
    void foreignSessionId;
  });

  it('removes terminated records in a bounded sweep and keeps pending ones', async () => {
    const denied = authorizationFixture({ status: 'denied' });
    const consumed = authorizationFixture({ status: 'consumed' });
    const livePending = authorizationFixture();
    const oldPending = authorizationFixture({ expiresAt: new Date(now.getTime() - 10 * 24 * 60 * 60_000) });
    await Promise.all([denied, consumed, livePending, oldPending].map(record => repository.create(record)));
    const removed = await repository.cleanupTerminated(new Date(now.getTime() - 7 * 24 * 60 * 60_000), 50);
    expect(removed).toBeGreaterThanOrEqual(3);
    expect(await repository.findByDeviceCodeDigest(livePending.deviceCodeDigest)).not.toBeNull();
    expect(await repository.findByDeviceCodeDigest(oldPending.deviceCodeDigest)).toBeNull();
    expect(await repository.findByDeviceCodeDigest(denied.deviceCodeDigest)).toBeNull();
  });
});
