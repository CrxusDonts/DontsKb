import { and, eq, lt, or, sql } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import { authDeviceAuthorizations, authRefreshTokens, authSessions, workspaceMembers } from '../../../db/schema';
import type {
  DeviceClaimInput,
  DeviceClaimResult,
  DeviceAuthorizationRepository,
} from '../application/device-authorization-ports';
import type { AuthSession } from '../domain/auth-session';
import type { DeviceAuthorization } from '../domain/device-authorization';

/** Row locking discipline follows the refresh-rotation repository: family lock first
 * (here the authorization row), then re-read authorization, session and membership state
 * at READ COMMITTED inside the same transaction. */
export class DrizzleDeviceAuthorizationRepository implements DeviceAuthorizationRepository {
  constructor(private readonly database: DatabaseClient) {}

  async create(authorization: DeviceAuthorization): Promise<void> {
    await this.database.insert(authDeviceAuthorizations).values(authorization);
  }

  async findByDeviceCodeDigest(digest: string): Promise<DeviceAuthorization | null> {
    const [row] = await this.database
      .select()
      .from(authDeviceAuthorizations)
      .where(eq(authDeviceAuthorizations.deviceCodeDigest, digest))
      .limit(1);
    return row ? toDomain(row) : null;
  }

  async findByUserCodeDigest(digest: string): Promise<DeviceAuthorization | null> {
    const [row] = await this.database
      .select()
      .from(authDeviceAuthorizations)
      .where(eq(authDeviceAuthorizations.userCodeDigest, digest))
      .limit(1);
    return row ? toDomain(row) : null;
  }

  async markPolled(id: string, at: Date, pollIntervalMs: number): Promise<void> {
    await this.database
      .update(authDeviceAuthorizations)
      .set({ lastPolledAt: at, pollIntervalMs })
      .where(eq(authDeviceAuthorizations.id, id));
  }

  async decide(
    id: string,
    decision: 'allow' | 'deny',
    actor: { userId: string; workspaceId: string },
    now: Date,
  ): Promise<boolean> {
    const status = decision === 'allow' ? 'approved' : 'denied';
    const updated = await this.database
      .update(authDeviceAuthorizations)
      .set({ status, userId: actor.userId, workspaceId: actor.workspaceId, decidedAt: now })
      .where(
        and(
          eq(authDeviceAuthorizations.id, id),
          eq(authDeviceAuthorizations.status, 'pending'),
          sql`${authDeviceAuthorizations.expiresAt} > ${now}`,
        ),
      )
      .returning({ id: authDeviceAuthorizations.id });
    return updated.length > 0;
  }

  async claimApproved(input: DeviceClaimInput): Promise<DeviceClaimResult> {
    return this.database.transaction(async tx => {
      const [authorization] = await tx
        .select()
        .from(authDeviceAuthorizations)
        .where(eq(authDeviceAuthorizations.deviceCodeDigest, input.deviceCodeDigest))
        .for('update')
        .limit(1);
      if (
        !authorization ||
        authorization.status !== 'approved' ||
        authorization.userId === null ||
        authorization.workspaceId === null ||
        authorization.expiresAt.getTime() <= input.now.getTime()
      ) {
        return { outcome: 'not_claimable' };
      }
      const [membership] = await tx
        .select({ userId: workspaceMembers.userId })
        .from(workspaceMembers)
        .where(
          and(
            eq(workspaceMembers.userId, authorization.userId),
            eq(workspaceMembers.workspaceId, authorization.workspaceId),
          ),
        )
        .limit(1);
      if (!membership) return { outcome: 'membership_missing' };
      const session: AuthSession = {
        id: input.sessionId,
        userId: authorization.userId,
        createdAt: input.now,
        expiresAt: new Date(input.now.getTime() + 30 * 24 * 60 * 60 * 1000),
        revokedAt: null,
      };
      await tx.insert(authSessions).values({ ...session, clientKind: 'cli', clientName: authorization.displayName });
      await tx.insert(authRefreshTokens).values({ ...input.credential, sessionId: session.id });
      await tx
        .update(authDeviceAuthorizations)
        .set({ status: 'consumed', consumedAt: input.now })
        .where(eq(authDeviceAuthorizations.id, authorization.id));
      return { outcome: 'claimed', session, displayName: authorization.displayName };
    });
  }

  async cleanupTerminated(before: Date, limit: number): Promise<number> {
    // PostgreSQL DELETE has no LIMIT; bound the sweep by selecting candidate ids first.
    const candidates = await this.database
      .select({ id: authDeviceAuthorizations.id })
      .from(authDeviceAuthorizations)
      .where(
        or(
          eq(authDeviceAuthorizations.status, 'denied'),
          eq(authDeviceAuthorizations.status, 'consumed'),
          and(eq(authDeviceAuthorizations.status, 'pending'), lt(authDeviceAuthorizations.expiresAt, before)),
          and(eq(authDeviceAuthorizations.status, 'approved'), lt(authDeviceAuthorizations.decidedAt, before)),
        ),
      )
      .limit(limit);
    if (candidates.length === 0) return 0;
    const removed = await this.database
      .delete(authDeviceAuthorizations)
      .where(or(...candidates.map(candidate => eq(authDeviceAuthorizations.id, candidate.id))))
      .returning({ id: authDeviceAuthorizations.id });
    return removed.length;
  }
}

type AuthorizationRow = typeof authDeviceAuthorizations.$inferSelect;

function toDomain(row: AuthorizationRow): DeviceAuthorization {
  return {
    id: row.id,
    deviceCodeDigest: row.deviceCodeDigest,
    userCodeDigest: row.userCodeDigest,
    displayName: row.displayName,
    status: row.status,
    userId: row.userId,
    workspaceId: row.workspaceId,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    decidedAt: row.decidedAt,
    consumedAt: row.consumedAt,
    lastPolledAt: row.lastPolledAt,
    pollIntervalMs: row.pollIntervalMs,
  };
}
