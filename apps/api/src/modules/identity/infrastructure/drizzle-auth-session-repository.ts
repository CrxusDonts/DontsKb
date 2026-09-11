import { and, desc, eq, gt, isNull } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import { authRefreshTokens, authSessions } from '../../../db/schema';
import type {
  AuthSessionClient,
  AuthSessionClientRecord,
  AuthSessionRepository,
  RefreshCredential,
} from '../application/auth-ports';
import { isActiveSession, type AuthSession } from '../domain/auth-session';
export class DrizzleAuthSessionRepository implements AuthSessionRepository {
  constructor(private readonly database: DatabaseClient) {}
  async create(
    session: AuthSession,
    credential: RefreshCredential,
    client: AuthSessionClient = { kind: 'web', name: null },
  ): Promise<void> {
    await this.database.transaction(async tx => {
      await tx.insert(authSessions).values({ ...session, clientKind: client.kind, clientName: client.name });
      await tx.insert(authRefreshTokens).values(credential);
    });
  }
  async findActive(id: string, now: Date): Promise<AuthSession | null> {
    const [session] = await this.database
      .select()
      .from(authSessions)
      .where(and(eq(authSessions.id, id), isNull(authSessions.revokedAt), gt(authSessions.expiresAt, now)))
      .limit(1);
    return session ?? null;
  }
  async rotate(digest: string, next: Omit<RefreshCredential, 'sessionId'>, now: Date): Promise<AuthSession | null> {
    return this.database.transaction(async tx => {
      const [candidate] = await tx
        .select({ sessionId: authRefreshTokens.sessionId })
        .from(authRefreshTokens)
        .where(eq(authRefreshTokens.digest, digest))
        .limit(1);
      if (!candidate) return null;
      const [session] = await tx
        .select()
        .from(authSessions)
        .where(eq(authSessions.id, candidate.sessionId))
        .for('update');
      if (!session || !isActiveSession(session, now)) return null;
      // Every mutation takes the family lock first, then re-reads token state at READ COMMITTED.
      const [credential] = await tx
        .select()
        .from(authRefreshTokens)
        .where(eq(authRefreshTokens.digest, digest))
        .limit(1);
      if (!credential) return null;
      if (credential.usedAt !== null) {
        await tx.update(authSessions).set({ revokedAt: now }).where(eq(authSessions.id, session.id));
        // Return, do not throw: the revocation must commit before HTTP returns 401.
        return null;
      }
      await tx.update(authRefreshTokens).set({ usedAt: now }).where(eq(authRefreshTokens.id, credential.id));
      await tx.insert(authRefreshTokens).values({ ...next, sessionId: session.id });
      return session;
    });
  }
  async revoke(digest: string, now: Date): Promise<void> {
    await this.database.transaction(async tx => {
      const [credential] = await tx
        .select({ sessionId: authRefreshTokens.sessionId })
        .from(authRefreshTokens)
        .where(eq(authRefreshTokens.digest, digest))
        .limit(1);
      if (!credential) return;
      const [session] = await tx
        .select()
        .from(authSessions)
        .where(eq(authSessions.id, credential.sessionId))
        .for('update');
      if (session && session.revokedAt === null)
        await tx.update(authSessions).set({ revokedAt: now }).where(eq(authSessions.id, session.id));
    });
  }
  async listClientSessions(userId: string, client: { kind: 'cli' }): Promise<AuthSessionClientRecord[]> {
    const rows = await this.database
      .select({
        id: authSessions.id,
        clientKind: authSessions.clientKind,
        clientName: authSessions.clientName,
        createdAt: authSessions.createdAt,
        expiresAt: authSessions.expiresAt,
        revokedAt: authSessions.revokedAt,
      })
      .from(authSessions)
      .where(and(eq(authSessions.userId, userId), eq(authSessions.clientKind, client.kind)))
      .orderBy(desc(authSessions.createdAt))
      .limit(100);
    return rows;
  }
  async revokeUserSession(userId: string, sessionId: string, now: Date): Promise<boolean> {
    return this.database.transaction(async tx => {
      const [session] = await tx
        .select()
        .from(authSessions)
        .where(and(eq(authSessions.id, sessionId), eq(authSessions.userId, userId)))
        .for('update');
      if (!session) return false;
      if (session.revokedAt === null)
        await tx.update(authSessions).set({ revokedAt: now }).where(eq(authSessions.id, session.id));
      return true;
    });
  }
}
