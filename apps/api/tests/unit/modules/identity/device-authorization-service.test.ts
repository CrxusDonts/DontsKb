import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type {
  AuthSessionRepository,
  AuthSessionClientRecord,
} from '../../../../src/modules/identity/application/auth-ports';
import type {
  DeviceClaimInput,
  DeviceClaimResult,
  DeviceAuthorizationRepository,
} from '../../../../src/modules/identity/application/device-authorization-ports';
import { DeviceAuthorizationService } from '../../../../src/modules/identity/application/device-authorization-service';
import {
  DEVICE_AUTHORIZATION_TTL_MS,
  DeviceAuthorizationDenied,
  DeviceAuthorizationConsumed,
  DeviceAuthorizationExpired,
  DeviceAuthorizationNotDecidable,
  DeviceAuthorizationPending,
  DeviceAuthorizationSlowDown,
  DeviceCodeInvalid,
  DeviceUserCodeInvalid,
  DeviceUserCodeNotFound,
  digestCode,
  normalizeDisplayName,
  normalizeUserCode,
  type DeviceAuthorization,
} from '../../../../src/modules/identity/domain/device-authorization';
import { JwtAccessTokens } from '../../../../src/modules/identity/infrastructure/jwt-access-tokens';

class MemoryAuthorizations implements DeviceAuthorizationRepository {
  rows = new Map<string, DeviceAuthorization>();
  cleanupCalls: Date[] = [];
  claims: DeviceClaimInput[] = [];
  async create(authorization: DeviceAuthorization) {
    this.rows.set(authorization.id, { ...authorization });
  }
  async findByDeviceCodeDigest(digest: string) {
    return [...this.rows.values()].find(row => row.deviceCodeDigest === digest) ?? null;
  }
  async findByUserCodeDigest(digest: string) {
    return [...this.rows.values()].find(row => row.userCodeDigest === digest) ?? null;
  }
  async markPolled(id: string, at: Date, pollIntervalMs: number) {
    const row = this.rows.get(id)!;
    row.lastPolledAt = at;
    row.pollIntervalMs = pollIntervalMs;
  }
  async decide(id: string, decision: 'allow' | 'deny', actor: { userId: string; workspaceId: string }, now: Date) {
    const row = this.rows.get(id);
    if (!row || row.status !== 'pending' || row.expiresAt.getTime() <= now.getTime()) return false;
    row.status = decision === 'allow' ? 'approved' : 'denied';
    row.userId = actor.userId;
    row.workspaceId = actor.workspaceId;
    row.decidedAt = now;
    return true;
  }
  async claimApproved(input: DeviceClaimInput): Promise<DeviceClaimResult> {
    this.claims.push(input);
    const row = [...this.rows.values()].find(candidate => candidate.deviceCodeDigest === input.deviceCodeDigest)!;
    if (row.status !== 'approved' || row.expiresAt.getTime() <= input.now.getTime())
      return { outcome: 'not_claimable' };
    if (!this.membership) return { outcome: 'membership_missing' };
    if (this.claims.filter(claim => claim.deviceCodeDigest === input.deviceCodeDigest).length > 1)
      return { outcome: 'not_claimable' };
    row.status = 'consumed';
    const session = {
      id: input.sessionId,
      userId: row.userId!,
      createdAt: input.now,
      expiresAt: new Date(input.now.getTime() + 30 * 24 * 60 * 60 * 1000),
      revokedAt: null,
    };
    this.createdSessions.push({ ...session, clientKind: 'cli', clientName: row.displayName });
    return { outcome: 'claimed', session, displayName: row.displayName };
  }
  async cleanupTerminated(before: Date, _limit: number) {
    this.cleanupCalls.push(before);
    let removed = 0;
    for (const [id, row] of this.rows) {
      if (row.status === 'denied' || row.status === 'consumed') {
        this.rows.delete(id);
        removed += 1;
      }
    }
    return removed;
  }
  membership = true;
  createdSessions: { id: string; userId: string; clientKind: 'web' | 'cli'; clientName: string | null }[] = [];
}

class MemorySessions implements AuthSessionRepository {
  constructor(private readonly records: AuthSessionClientRecord[] = []) {}
  async create(): Promise<void> {}
  async findActive(): Promise<null> {
    return null;
  }
  async rotate(): Promise<null> {
    return null;
  }
  async revoke(): Promise<void> {}
  async listClientSessions(): Promise<AuthSessionClientRecord[]> {
    return this.records;
  }
  revoked: string[] = [];
  async revokeUserSession(_userId: string, sessionId: string): Promise<boolean> {
    if (!this.revocable) return false;
    this.revoked.push(sessionId);
    return true;
  }
  revocable = true;
}

function setup() {
  let now = new Date('2026-09-11T00:00:00Z');
  const authorizations = new MemoryAuthorizations();
  const sessions = new MemorySessions();
  const service = new DeviceAuthorizationService(
    authorizations,
    sessions,
    new JwtAccessTokens({ secret: 'device-authorization-test-secret-32-bytes!', origin: 'https://kb.example.test' }),
    'https://kb.example.test',
    () => now,
  );
  const advance = (ms: number) => {
    now = new Date(now.getTime() + ms);
  };
  return {
    service,
    authorizations,
    sessions,
    advance,
    get now() {
      return now;
    },
  };
}

describe('device authorization use cases', () => {
  it('authorizes with entropy-rich codes, digests only, and a bounded verification link', async () => {
    const { service, authorizations, advance } = setup();
    const grant = await service.authorize('My CLI');
    expect(grant.userCode).toMatch(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}$/);
    expect(grant.verificationUri).toBe('https://kb.example.test/authorize-device');
    expect(grant.verificationUriComplete).toBe(`https://kb.example.test/authorize-device?user_code=${grant.userCode}`);
    expect(grant.expiresIn).toBe(600);
    expect(grant.interval).toBe(5);
    expect(Buffer.from(grant.deviceCode, 'base64url')).toHaveLength(32);
    const stored = [...authorizations.rows.values()][0]!;
    expect(JSON.stringify(stored)).not.toContain(grant.deviceCode);
    expect(stored.deviceCodeDigest).toBe(digestCode(grant.deviceCode));
    expect(stored.expiresAt.getTime() - stored.createdAt.getTime()).toBe(DEVICE_AUTHORIZATION_TTL_MS);
    advance(24 * 60 * 60 * 1000);
    await service.authorize('My CLI');
    expect(authorizations.cleanupCalls.length).toBe(2);
  });

  it('rejects an unusable display name without storing anything and sanitizes control characters', async () => {
    const { service, authorizations } = setup();
    await expect(service.authorize('   ')).rejects.toThrow(DeviceCodeInvalid);
    await expect(service.authorize('\u0000\u0007\u001f')).rejects.toThrow(DeviceCodeInvalid);
    await expect(service.authorize('x'.repeat(101))).rejects.toThrow(DeviceCodeInvalid);
    const sanitized = await service.authorize('bad\u0000name');
    expect(sanitized.userCode).toBeDefined();
    expect([...authorizations.rows.values()][0]!.displayName).toBe('bad name');
  });

  it('reports pending before approval, then issues a single token pair after approval', async () => {
    const { service, authorizations, advance } = setup();
    const grant = await service.authorize('My CLI');
    advance(6_000);
    await expect(service.poll(grant.deviceCode)).rejects.toThrow(DeviceAuthorizationPending);
    const actor = { userId: randomUUID(), workspaceId: randomUUID() };
    await service.decide(grant.userCode, 'allow', actor);
    advance(6_000);
    const pair = await service.poll(grant.deviceCode);
    expect(pair).toMatchObject({ tokenType: 'Bearer', expiresIn: 900 });
    expect(Buffer.from(pair.refreshToken, 'base64url')).toHaveLength(32);
    const session = authorizations.createdSessions[0]!;
    expect(session.clientKind).toBe('cli');
    expect(session.clientName).toBe('My CLI');
    advance(6_000);
    await expect(service.poll(grant.deviceCode)).rejects.toThrow(DeviceAuthorizationConsumed);
  });

  it('slows down a client that polls faster than its interval', async () => {
    const { service, authorizations } = setup();
    const grant = await service.authorize('My CLI');
    await expect(service.poll(grant.deviceCode)).rejects.toThrow(DeviceAuthorizationPending);
    await expect(service.poll(grant.deviceCode)).rejects.toThrow(DeviceAuthorizationSlowDown);
    const stored = [...authorizations.rows.values()][0]!;
    expect(stored.pollIntervalMs).toBe(10_000);
  });

  it('propagates denial and expiry from the poll endpoint', async () => {
    const { service, advance } = setup();
    const denied = await service.authorize('My CLI');
    await service.decide(denied.userCode, 'deny', { userId: randomUUID(), workspaceId: randomUUID() });
    advance(6_000);
    await expect(service.poll(denied.deviceCode)).rejects.toThrow(DeviceAuthorizationDenied);
    const expired = await service.authorize('My CLI');
    advance(DEVICE_AUTHORIZATION_TTL_MS + 1_000);
    await expect(service.poll(expired.deviceCode)).rejects.toThrow(DeviceAuthorizationExpired);
  });

  it('rejects malformed and unknown device codes', async () => {
    const { service } = setup();
    await expect(service.poll('short')).rejects.toThrow(DeviceCodeInvalid);
    await expect(service.poll('A'.repeat(43))).rejects.toThrow(DeviceCodeInvalid);
  });

  it('lets the logged-in owner allow a pending request exactly once, binding their identity', async () => {
    const { service, authorizations } = setup();
    const grant = await service.authorize('My CLI');
    const actor = { userId: randomUUID(), workspaceId: randomUUID() };
    await expect(service.decide('4444-4444', 'allow', actor)).rejects.toThrow(DeviceUserCodeNotFound);
    await expect(service.decide(grant.userCode, 'allow', actor)).resolves.toEqual({ status: 'approved' });
    await expect(service.decide(grant.userCode, 'deny', actor)).rejects.toThrow(DeviceAuthorizationNotDecidable);
    const stored = [...authorizations.rows.values()][0]!;
    expect(stored.status).toBe('approved');
    expect(stored.userId).toBe(actor.userId);
    expect(stored.workspaceId).toBe(actor.workspaceId);
  });

  it('refuses to decide an expired or malformed user code', async () => {
    const { service, advance } = setup();
    const grant = await service.authorize('My CLI');
    advance(DEVICE_AUTHORIZATION_TTL_MS + 1_000);
    await expect(
      service.decide(grant.userCode, 'allow', { userId: randomUUID(), workspaceId: randomUUID() }),
    ).rejects.toThrow(DeviceAuthorizationNotDecidable);
    await expect(
      service.decide('!!!!-!!!!', 'allow', { userId: randomUUID(), workspaceId: randomUUID() }),
    ).rejects.toThrow(DeviceUserCodeInvalid);
  });

  it('inspects a request by user code in any spelling and hides expired pending requests', async () => {
    const { service, advance } = setup();
    const grant = await service.authorize('验收终端');
    const inspection = await service.inspect(` ${grant.userCode.toLowerCase().replace('-', '')} `);
    expect(inspection).toMatchObject({ displayName: '验收终端', status: 'pending' });
    advance(DEVICE_AUTHORIZATION_TTL_MS + 1_000);
    expect((await service.inspect(grant.userCode)).status).toBe('denied');
    await expect(service.inspect('ZZZZ-ZZZZ')).rejects.toThrow(DeviceUserCodeNotFound);
  });

  it('lists and revokes only CLI sessions owned by the user', async () => {
    const records: AuthSessionClientRecord[] = [
      {
        id: randomUUID(),
        clientKind: 'cli',
        clientName: 'My CLI',
        createdAt: new Date(),
        expiresAt: new Date(),
        revokedAt: null,
      },
    ];
    const sessions = new MemorySessions(records);
    const service = new DeviceAuthorizationService(
      new MemoryAuthorizations(),
      sessions,
      new JwtAccessTokens({ secret: 'device-authorization-test-secret-32-bytes!', origin: 'https://kb.example.test' }),
      'https://kb.example.test',
    );
    const userId = randomUUID();
    expect(await service.listDevices(userId)).toEqual(records);
    await expect(service.revokeDevice(userId, 'not-a-uuid')).rejects.toThrow(DeviceUserCodeNotFound);
    sessions.revocable = false;
    await expect(service.revokeDevice(userId, randomUUID())).rejects.toThrow(DeviceUserCodeNotFound);
    sessions.revocable = true;
    const sessionId = randomUUID();
    await service.revokeDevice(userId, sessionId);
    expect(sessions.revoked).toEqual([sessionId]);
  });
});

describe('user code helpers', () => {
  it('normalizes spacing, case and dashes, and rejects letters outside the alphabet', () => {
    expect(normalizeUserCode(' abcd-2345 ')).toBe('ABCD-2345');
    expect(normalizeUserCode('ABCD2345')).toBe('ABCD-2345');
    expect(normalizeUserCode('AB1D-2345')).toBeNull();
    expect(normalizeUserCode('ABCD-234')).toBeNull();
    expect(normalizeDisplayName('  多 空格\u0007名称  ')).toBe('多 空格 名称');
    expect(normalizeDisplayName('')).toBeNull();
  });
});
