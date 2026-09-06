import type { AuthSession } from '../domain/auth-session';

export interface RefreshCredential {
  id: string;
  sessionId: string;
  digest: string;
  createdAt: Date;
  usedAt: Date | null;
}
export interface CredentialVerifier { verify(email: string, password: string): Promise<string | null>; }
export interface AuthSessionRepository {
  create(session: AuthSession, credential: RefreshCredential): Promise<void>;
  findActive(id: string, now: Date): Promise<AuthSession | null>;
  rotate(digest: string, next: Omit<RefreshCredential, 'sessionId'>, now: Date): Promise<AuthSession | null>;
  revoke(digest: string, now: Date): Promise<void>;
}
export interface AccessIdentity { userId: string; sessionId: string; }
export interface AccessTokens {
  sign(identity: AccessIdentity, now: Date): Promise<string>;
  verify(token: string, now: Date): Promise<AccessIdentity>;
}
