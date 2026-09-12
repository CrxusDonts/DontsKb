import { randomUUID } from 'node:crypto';
import { decodeJwt, decodeProtectedHeader, SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import { JwtAccessTokens } from '../../../../src/modules/identity/infrastructure/jwt-access-tokens';

const secret = 'test-jwt-signing-key-with-at-least-32-bytes';
const origin = 'https://kb.example.test';
const now = new Date('2026-09-06T00:00:00Z');
const iat = now.getTime() / 1000;
const identity = { userId: randomUUID(), sessionId: randomUUID() };
const tokens = () => new JwtAccessTokens({ secret, origin });
async function crafted(changes: Record<string, unknown> = {}, header = { alg: 'HS256', typ: 'at+jwt' }, key = secret) {
  return new SignJWT({
    sub: identity.userId,
    sid: identity.sessionId,
    jti: randomUUID(),
    iat,
    exp: iat + 900,
    iss: origin,
    aud: 'dontskb-api',
    ...changes,
  })
    .setProtectedHeader(header)
    .sign(new TextEncoder().encode(key));
}

describe('JWT access tokens', () => {
  it('issues a verifiable 15 minute typed JWT with distinct IDs', async () => {
    const first = await tokens().sign(identity, now);
    expect(await tokens().verify(first, now)).toEqual(identity);
    expect(decodeProtectedHeader(first)).toEqual({ alg: 'HS256', typ: 'at+jwt' });
    expect(decodeJwt(first)).toMatchObject({
      sub: identity.userId,
      sid: identity.sessionId,
      iat,
      exp: iat + 900,
      iss: origin,
      aud: 'dontskb-api',
    });
    expect(decodeJwt(first).jti).not.toBe(decodeJwt(await tokens().sign(identity, now)).jti);
  });
  it.each([
    { iat: iat - 905, exp: iat - 5 },
    { iat: iat + 6 },
    { iat: 'bad' },
    { exp: undefined },
    { sub: 'not-uuid' },
    { sid: 'not-uuid' },
    { jti: undefined },
    { iss: 'https://evil.test' },
    { aud: 'other-api' },
    { iat: undefined },
    { exp: iat + 901 },
  ])('rejects invalid required claims %j', async claims => {
    await expect(tokens().verify(await crafted(claims), now)).rejects.toThrow('Invalid credentials');
  });
  it('allows at most five seconds of clock tolerance', async () => {
    expect(await tokens().verify(await crafted({ iat: iat - 904, exp: iat - 4 }), now)).toEqual(identity);
  });
  it('rejects signature, algorithm, type and opaque refresh credentials', async () => {
    for (const token of [
      await crafted({}, undefined, 'different-key-with-at-least-32-bytes'),
      await crafted({}, { alg: 'HS384', typ: 'at+jwt' }),
      await crafted({}, { alg: 'HS256', typ: 'JWT' }),
      'opaque-refresh',
      'eyJhbGciOiJub25lIn0.e30.',
    ]) {
      await expect(tokens().verify(token, now)).rejects.toThrow('Invalid credentials');
    }
  });
  it.each([undefined, '', 'too-short'])('requires an explicit strong JWT key %s', value => {
    expect(() => new JwtAccessTokens({ secret: value, origin })).toThrow('JWT_SECRET');
  });
  it('requires an explicit issuer origin', () => {
    expect(() => new JwtAccessTokens({ secret, origin: undefined })).toThrow('APP_ORIGIN');
  });
});
