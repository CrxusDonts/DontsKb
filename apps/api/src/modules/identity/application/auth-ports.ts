import type { AuthSession } from '../domain/auth-session';

export interface RefreshCredential {
  id: string;
  sessionId: string;
  digest: string;
  createdAt: Date;
  usedAt: Date | null;
}
export interface CredentialVerifier {
  verify(email: string, password: string): Promise<string | null>;
}
export interface AuthSessionClient {
  kind: 'web' | 'cli';
  name: string | null;
}
export interface AuthSessionRepository {
  create(session: AuthSession, credential: RefreshCredential, client?: AuthSessionClient): Promise<void>;
  findActive(id: string, now: Date): Promise<AuthSession | null>;
  rotate(digest: string, next: Omit<RefreshCredential, 'sessionId'>, now: Date): Promise<AuthSession | null>;
  revoke(digest: string, now: Date): Promise<void>;
  /** CLI ("authorized devices") sessions owned by the user, most recent first. */
  listClientSessions(userId: string, client: { kind: 'cli' }): Promise<AuthSessionClientRecord[]>;
  /** Revokes the session only when it belongs to the user. Returns false when unknown or foreign. */
  revokeUserSession(userId: string, sessionId: string, now: Date): Promise<boolean>;
}
export interface AuthSessionClientRecord {
  id: string;
  clientKind: 'web' | 'cli';
  clientName: string | null;
  createdAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
}
export interface AccessIdentity {
  userId: string;
  sessionId: string;
}
export interface AccessTokens {
  sign(identity: AccessIdentity, now: Date): Promise<string>;
  verify(token: string, now: Date): Promise<AccessIdentity>;
}
