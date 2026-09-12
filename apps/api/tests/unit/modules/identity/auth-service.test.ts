import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { AuthService } from '../../../../src/modules/identity/application/auth-service';
import type {
  AuthSessionClientRecord,
  AuthSessionRepository,
  RefreshCredential,
} from '../../../../src/modules/identity/application/auth-ports';
import type { AuthSession } from '../../../../src/modules/identity/domain/auth-session';
import { JwtAccessTokens } from '../../../../src/modules/identity/infrastructure/jwt-access-tokens';

class MemorySessions implements AuthSessionRepository {
  sessions = new Map<string, AuthSession>();
  credentials = new Map<string, RefreshCredential>();
  async create(session: AuthSession, credential: RefreshCredential) {
    this.sessions.set(session.id, session);
    this.credentials.set(credential.digest, credential);
  }
  async findActive(id: string, now: Date) {
    const session = this.sessions.get(id);
    return session && !session.revokedAt && session.expiresAt > now ? session : null;
  }
  async rotate(digest: string, next: Omit<RefreshCredential, 'sessionId'>, now: Date) {
    const credential = this.credentials.get(digest);
    const session = credential && (await this.findActive(credential.sessionId, now));
    if (!credential || !session) return null;
    if (credential.usedAt) {
      session.revokedAt = now;
      return null;
    }
    credential.usedAt = now;
    this.credentials.set(next.digest, { ...next, sessionId: session.id });
    return session;
  }
  async revoke(digest: string, now: Date) {
    const c = this.credentials.get(digest);
    const s = c && this.sessions.get(c.sessionId);
    if (s) s.revokedAt = now;
  }
  async listClientSessions(): Promise<AuthSessionClientRecord[]> {
    return [];
  }
  async revokeUserSession(): Promise<boolean> {
    return false;
  }
}
function setup() {
  let now = new Date('2026-09-06T00:00:00Z');
  const userId = randomUUID();
  const sessions = new MemorySessions();
  const service = new AuthService(
    { verify: async (email, password) => (email === 'owner@example.test' && password === 'correct' ? userId : null) },
    sessions,
    new JwtAccessTokens({ secret: 'auth-service-test-secret-at-least-32-bytes', origin: 'https://kb.example.test' }),
    () => now,
  );
  return {
    service,
    sessions,
    userId,
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
  };
}
describe('authentication use cases', () => {
  it('logs in with normalized email and only stores digests, rotating within fixed 30 days', async () => {
    const { service, sessions, userId, advance } = setup();
    const first = await service.login(' OWNER@example.test ', 'correct');
    expect(first).toMatchObject({ tokenType: 'Bearer', expiresIn: 900, refreshExpiresAt: '2026-10-06T00:00:00.000Z' });
    expect(Buffer.from(first.refreshToken, 'base64url')).toHaveLength(32);
    expect(JSON.stringify([...sessions.credentials.values()])).not.toContain(first.refreshToken);
    expect(await service.authenticate(first.accessToken)).toBe(userId);
    advance(24 * 60 * 60 * 1000);
    const second = await service.refresh(first.refreshToken);
    expect(second.refreshExpiresAt).toBe(first.refreshExpiresAt);
    expect(second.refreshToken).not.toBe(first.refreshToken);
    await expect(service.refresh(first.refreshToken)).rejects.toThrow('Invalid credentials');
    await expect(service.authenticate(second.accessToken)).rejects.toThrow('Invalid credentials');
  });
  it('rejects refresh at the fixed expiry boundary', async () => {
    const { service, advance } = setup();
    const pair = await service.login('owner@example.test', 'correct');
    advance(30 * 24 * 60 * 60 * 1000);
    await expect(service.refresh(pair.refreshToken)).rejects.toThrow('Invalid credentials');
  });
  it('logout accepts a consumed credential and immediately revokes only its session', async () => {
    const { service } = setup();
    const first = await service.login('owner@example.test', 'correct');
    const other = await service.login('owner@example.test', 'correct');
    const rotated = await service.refresh(first.refreshToken);
    await service.logout(first.refreshToken);
    await service.logout(first.refreshToken);
    await service.logout('a'.repeat(43));
    await expect(service.authenticate(rotated.accessToken)).rejects.toThrow('Invalid credentials');
    expect(await service.authenticate(other.accessToken)).toBeTruthy();
  });
  it('keeps wrong-password and unknown-user errors identical while propagating database outages', async () => {
    const { service, sessions } = setup();
    for (const [email, password] of [
      ['owner@example.test', 'wrong'],
      ['unknown@example.test', 'correct'],
    ])
      await expect(service.login(email!, password!)).rejects.toThrow('Invalid credentials');
    sessions.findActive = async () => {
      throw new Error('database unavailable');
    };
    const pair = await service.login('owner@example.test', 'correct');
    await expect(service.authenticate(pair.accessToken)).rejects.toThrow('database unavailable');
  });
  it('rejects a valid access token whose subject does not own the session', async () => {
    const { service, sessions } = setup();
    const pair = await service.login('owner@example.test', 'correct');
    for (const session of sessions.sessions.values()) session.userId = randomUUID();
    await expect(service.authenticate(pair.accessToken)).rejects.toThrow('Invalid credentials');
  });
});
