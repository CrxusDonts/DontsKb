import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createAuthSession, InvalidCredentials, type AuthSession } from '../domain/auth-session';
import type { AccessTokens, AuthSessionRepository, CredentialVerifier } from './auth-ports';
export interface TokenPair {
  tokenType: 'Bearer';
  accessToken: string;
  expiresIn: 900;
  refreshToken: string;
  refreshExpiresAt: string;
}
export class AuthService {
  constructor(
    private readonly credentials: CredentialVerifier,
    private readonly sessions: AuthSessionRepository,
    private readonly tokens: AccessTokens,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async login(email: string, password: string): Promise<TokenPair> {
    const userId = await this.credentials.verify(email.trim().toLowerCase(), password);
    if (userId === null) throw new InvalidCredentials();
    const now = this.clock();
    const session = createAuthSession(randomUUID(), userId, now);
    const refreshToken = randomBytes(32).toString('base64url');
    const pair = await this.pair(session, refreshToken, now);
    await this.sessions.create(session, {
      id: randomUUID(),
      sessionId: session.id,
      digest: digest(refreshToken),
      createdAt: now,
      usedAt: null,
    });
    return pair;
  }

  async refresh(refreshToken: string): Promise<TokenPair> {
    const now = this.clock();
    const nextToken = randomBytes(32).toString('base64url');
    const session = await this.sessions.rotate(
      digest(refreshToken),
      { id: randomUUID(), digest: digest(nextToken), createdAt: now, usedAt: null },
      now,
    );
    if (session === null) throw new InvalidCredentials();
    return this.pair(session, nextToken, now);
  }

  async logout(refreshToken: string): Promise<void> {
    await this.sessions.revoke(digest(refreshToken), this.clock());
  }

  async authenticate(accessToken: string): Promise<string> {
    return (await this.authenticateIdentity(accessToken)).userId;
  }

  async authenticateIdentity(accessToken: string) {
    const now = this.clock();
    const identity = await this.tokens.verify(accessToken, now);
    const session = await this.sessions.findActive(identity.sessionId, now);
    if (session === null || session.userId !== identity.userId) throw new InvalidCredentials();
    return identity;
  }

  private async pair(session: AuthSession, refreshToken: string, now: Date): Promise<TokenPair> {
    return {
      tokenType: 'Bearer',
      accessToken: await this.tokens.sign({ userId: session.userId, sessionId: session.id }, now),
      expiresIn: 900,
      refreshToken,
      refreshExpiresAt: session.expiresAt.toISOString(),
    };
  }
}

function digest(token: string): string {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new InvalidCredentials();
  return createHash('sha256').update(token).digest('hex');
}
