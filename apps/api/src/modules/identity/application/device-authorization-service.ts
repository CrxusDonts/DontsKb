import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  DEVICE_AUTHORIZATION_RETENTION_MS,
  DEVICE_AUTHORIZATION_TTL_MS,
  DEVICE_POLL_INTERVAL_MS,
  DEVICE_SLOW_DOWN_INCREMENT_MS,
  DeviceAuthorizationDenied,
  DeviceAuthorizationExpired,
  DeviceAuthorizationNotDecidable,
  DeviceAuthorizationPending,
  DeviceAuthorizationSlowDown,
  DeviceAuthorizationConsumed,
  DeviceCodeInvalid,
  DeviceUserCodeInvalid,
  DeviceUserCodeNotFound,
  digestCode,
  generateDeviceCode,
  generateUserCode,
  isDeviceCodeShape,
  isExpiredAuthorization,
  normalizeDisplayName,
  normalizeUserCode,
  type DeviceAuthorization,
} from '../domain/device-authorization';
import type { AccessTokens, AuthSessionRepository, AuthSessionClientRecord } from './auth-ports';
import type {
  DeviceAuthorizationDecision,
  DeviceAuthorizationGrant,
  DeviceAuthorizationInspection,
  DeviceAuthorizationRepository,
} from './device-authorization-ports';

export interface ActorScope {
  userId: string;
  workspaceId: string;
}

/** Application service for the first-party device flow. Code digests leave this service;
 * plaintext codes never do. Credential issuance reuses the same TokenPair shape as password login. */
export class DeviceAuthorizationService {
  constructor(
    private readonly authorizations: DeviceAuthorizationRepository,
    private readonly sessions: AuthSessionRepository,
    private readonly tokens: AccessTokens,
    private readonly appOrigin: string,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async authorize(displayName: string): Promise<DeviceAuthorizationGrant> {
    const name = normalizeDisplayName(displayName);
    if (name === null) throw new DeviceCodeInvalid();
    const now = this.clock();
    await this.authorizations.cleanupTerminated(new Date(now.getTime() - DEVICE_AUTHORIZATION_RETENTION_MS), 50);
    const deviceCode = generateDeviceCode();
    const userCode = generateUserCode();
    const authorization: DeviceAuthorization = {
      id: randomUUID(),
      deviceCodeDigest: digestCode(deviceCode),
      userCodeDigest: digestCode(userCode),
      displayName: name,
      status: 'pending',
      userId: null,
      workspaceId: null,
      createdAt: now,
      expiresAt: new Date(now.getTime() + DEVICE_AUTHORIZATION_TTL_MS),
      decidedAt: null,
      consumedAt: null,
      lastPolledAt: null,
      pollIntervalMs: DEVICE_POLL_INTERVAL_MS,
    };
    await this.authorizations.create(authorization);
    const verificationUri = `${this.appOrigin}/authorize-device`;
    return {
      deviceCode,
      userCode,
      verificationUri,
      verificationUriComplete: `${verificationUri}?user_code=${encodeURIComponent(userCode)}`,
      expiresIn: Math.floor(DEVICE_AUTHORIZATION_TTL_MS / 1000),
      interval: Math.floor(DEVICE_POLL_INTERVAL_MS / 1000),
    };
  }

  /** Resolves one polling step. Pending/slow-down/denied/expired/consumed are domain errors that
   * the HTTP layer maps to problem codes; success returns a fresh TokenPair exactly once. */
  async poll(deviceCode: string): Promise<{
    tokenType: 'Bearer';
    accessToken: string;
    expiresIn: 900;
    refreshToken: string;
    refreshExpiresAt: string;
  }> {
    if (!isDeviceCodeShape(deviceCode)) throw new DeviceCodeInvalid();
    const now = this.clock();
    const authorization = await this.authorizations.findByDeviceCodeDigest(digestCode(deviceCode));
    if (authorization === null) throw new DeviceCodeInvalid();
    if (
      authorization.lastPolledAt !== null &&
      now.getTime() - authorization.lastPolledAt.getTime() < authorization.pollIntervalMs
    ) {
      const intervalMs = authorization.pollIntervalMs + DEVICE_SLOW_DOWN_INCREMENT_MS;
      await this.authorizations.markPolled(authorization.id, authorization.lastPolledAt, intervalMs);
      throw new DeviceAuthorizationSlowDown(intervalMs);
    }
    await this.authorizations.markPolled(authorization.id, now, authorization.pollIntervalMs);
    if (authorization.status === 'denied') throw new DeviceAuthorizationDenied();
    if (authorization.status === 'consumed') throw new DeviceAuthorizationConsumed();
    if (isExpiredAuthorization(authorization, now)) throw new DeviceAuthorizationExpired();
    if (authorization.status !== 'approved' || authorization.userId === null || authorization.workspaceId === null)
      throw new DeviceAuthorizationPending(authorization.pollIntervalMs);

    const sessionId = randomUUID();
    const refreshToken = randomBytes(32).toString('base64url');
    const credential = { id: randomUUID(), digest: digestRefreshToken(refreshToken), createdAt: now, usedAt: null };
    const claimed = await this.authorizations.claimApproved({
      deviceCodeDigest: authorization.deviceCodeDigest,
      userId: authorization.userId,
      workspaceId: authorization.workspaceId,
      sessionId,
      credential,
      now,
    });
    if (claimed.outcome === 'membership_missing') throw new DeviceAuthorizationDenied();
    if (claimed.outcome === 'not_claimable') throw new DeviceAuthorizationConsumed();
    return {
      tokenType: 'Bearer',
      accessToken: await this.tokens.sign({ userId: claimed.session.userId, sessionId: claimed.session.id }, now),
      expiresIn: 900,
      refreshToken,
      refreshExpiresAt: claimed.session.expiresAt.toISOString(),
    };
  }

  async inspect(userCode: string, now: Date = this.clock()): Promise<DeviceAuthorizationInspection> {
    const normalized = normalizeUserCode(userCode);
    if (normalized === null) throw new DeviceUserCodeInvalid();
    const authorization = await this.authorizations.findByUserCodeDigest(digestCode(normalized));
    if (authorization === null) throw new DeviceUserCodeNotFound();
    return {
      displayName: authorization.displayName,
      status:
        isExpiredAuthorization(authorization, now) && authorization.status === 'pending'
          ? 'denied'
          : authorization.status,
      createdAt: authorization.createdAt,
      expiresAt: authorization.expiresAt,
    };
  }

  async decide(userCode: string, decision: 'allow' | 'deny', actor: ActorScope): Promise<DeviceAuthorizationDecision> {
    const normalized = normalizeUserCode(userCode);
    if (normalized === null) throw new DeviceUserCodeInvalid();
    const now = this.clock();
    const authorization = await this.authorizations.findByUserCodeDigest(digestCode(normalized));
    if (authorization === null) throw new DeviceUserCodeNotFound();
    if (isExpiredAuthorization(authorization, now)) throw new DeviceAuthorizationNotDecidable('expired');
    if (authorization.status !== 'pending') throw new DeviceAuthorizationNotDecidable('already_decided');
    const decided = await this.authorizations.decide(authorization.id, decision, actor, now);
    if (!decided) throw new DeviceAuthorizationNotDecidable('already_decided');
    return { status: decision === 'allow' ? 'approved' : 'denied' };
  }

  listDevices(userId: string): Promise<AuthSessionClientRecord[]> {
    return this.sessions.listClientSessions(userId, { kind: 'cli' });
  }

  async revokeDevice(userId: string, sessionId: string): Promise<void> {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sessionId))
      throw new DeviceUserCodeNotFound();
    const revoked = await this.sessions.revokeUserSession(userId, sessionId, this.clock());
    if (!revoked) throw new DeviceUserCodeNotFound();
  }
}

function digestRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
