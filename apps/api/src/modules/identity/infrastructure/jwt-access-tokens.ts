import { randomUUID } from 'node:crypto';
import { jwtVerify, SignJWT } from 'jose';
import type { AccessIdentity, AccessTokens } from '../application/auth-ports';
import { InvalidCredentials } from '../domain/auth-session';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export class JwtAccessTokens implements AccessTokens {
  private readonly key: Uint8Array;
  private readonly origin: string;
  constructor(config: { secret: string | undefined; origin: string | undefined }) {
    this.key = new TextEncoder().encode(config.secret ?? '');
    if (this.key.byteLength < 32) throw new Error('JWT_SECRET must be explicitly configured with at least 32 bytes.');
    try {
      const url = new URL(config.origin ?? '');
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error();
      this.origin = url.origin;
    } catch {
      throw new Error('APP_ORIGIN must be explicitly configured as an absolute HTTP(S) URL.');
    }
  }
  async sign(identity: AccessIdentity, now: Date): Promise<string> {
    const iat = Math.floor(now.getTime() / 1000);
    return new SignJWT({ sid: identity.sessionId })
      .setProtectedHeader({ alg: 'HS256', typ: 'at+jwt' })
      .setSubject(identity.userId)
      .setJti(randomUUID())
      .setIssuedAt(iat)
      .setExpirationTime(iat + 900)
      .setIssuer(this.origin)
      .setAudience('dontskb-api')
      .sign(this.key);
  }
  async verify(token: string, now: Date): Promise<AccessIdentity> {
    try {
      const { payload, protectedHeader } = await jwtVerify(token, this.key, {
        algorithms: ['HS256'],
        typ: 'at+jwt',
        issuer: this.origin,
        audience: 'dontskb-api',
        requiredClaims: ['sub', 'sid', 'jti', 'iat', 'exp', 'iss', 'aud'],
        clockTolerance: 5,
        currentDate: now,
      });
      if (
        protectedHeader.typ !== 'at+jwt' ||
        typeof payload.sub !== 'string' ||
        !uuid.test(payload.sub) ||
        typeof payload.sid !== 'string' ||
        !uuid.test(payload.sid) ||
        typeof payload.jti !== 'string' ||
        !uuid.test(payload.jti) ||
        !Number.isInteger(payload.iat) ||
        !Number.isInteger(payload.exp) ||
        payload.iat! > Math.floor(now.getTime() / 1000) + 5 ||
        payload.exp! <= payload.iat! ||
        payload.exp! - payload.iat! > 900
      )
        throw new InvalidCredentials();
      return { userId: payload.sub, sessionId: payload.sid };
    } catch {
      throw new InvalidCredentials();
    }
  }
}
