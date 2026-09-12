export interface AuthSession {
  id: string;
  userId: string;
  createdAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
}

export function createAuthSession(id: string, userId: string, now: Date): AuthSession {
  return { id, userId, createdAt: now, expiresAt: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000), revokedAt: null };
}

export function isActiveSession(session: AuthSession, now: Date): boolean {
  return session.revokedAt === null && session.expiresAt.getTime() > now.getTime();
}

export class InvalidCredentials extends Error {
  constructor() {
    super('Invalid credentials');
  }
}

export class LoginThrottled extends Error {
  constructor() {
    super('Too many login attempts');
  }
}
