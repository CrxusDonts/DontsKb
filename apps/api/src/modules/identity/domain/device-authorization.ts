import { createHash, randomBytes } from 'node:crypto';

/** First-party device authorization (RFC 8628 adapted). Codes are only stored as digests;
 * the plaintext device code exists solely in the poll response and the short user code
 * solely in the verification link. */
export type DeviceAuthorizationStatus = 'pending' | 'approved' | 'denied' | 'consumed';

export interface DeviceAuthorization {
  id: string;
  deviceCodeDigest: string;
  userCodeDigest: string;
  displayName: string;
  status: DeviceAuthorizationStatus;
  userId: string | null;
  workspaceId: string | null;
  createdAt: Date;
  expiresAt: Date;
  decidedAt: Date | null;
  consumedAt: Date | null;
  lastPolledAt: Date | null;
  pollIntervalMs: number;
}

export const DEVICE_AUTHORIZATION_TTL_MS = 10 * 60_000;
export const DEVICE_POLL_INTERVAL_MS = 5_000;
export const DEVICE_SLOW_DOWN_INCREMENT_MS = 5_000;
/** Expired, denied and consumed records are purged opportunistically so history stays bounded. */
export const DEVICE_AUTHORIZATION_RETENTION_MS = 7 * 24 * 60 * 60_000;

const USER_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const USER_CODE_LENGTH = 8;

export function generateDeviceCode(): string {
  // 32 random bytes -> 43 base64url characters: at least 256 bits of entropy.
  return randomBytes(32).toString('base64url');
}

export function generateUserCode(): string {
  const bytes = randomBytes(USER_CODE_LENGTH);
  let code = '';
  for (let index = 0; index < USER_CODE_LENGTH; index += 1) {
    code += USER_CODE_ALPHABET[bytes[index]! % USER_CODE_ALPHABET.length];
  }
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

export function isDeviceCodeShape(code: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(code);
}

/** Accepts the code with or without the dash, any case and stray spaces; returns the canonical form. */
export function normalizeUserCode(input: string): string | null {
  const compact = input.replaceAll(/[\s-]/g, '').toUpperCase();
  if (compact.length !== USER_CODE_LENGTH || [...compact].some(char => !USER_CODE_ALPHABET.includes(char))) return null;
  return `${compact.slice(0, 4)}-${compact.slice(4)}`;
}

export function digestCode(code: string): string {
  return createHash('sha256').update(code).digest('hex');
}

/** CLI-self-reported, untrusted display text bounded for web rendering. */
export function normalizeDisplayName(input: string): string | null {
  const name = input
    .replaceAll(/[\p{C}]/gu, ' ')
    .trim()
    .replaceAll(/\s+/g, ' ');
  if (name.length < 1 || name.length > 100) return null;
  return name;
}

export function isExpiredAuthorization(authorization: DeviceAuthorization, now: Date): boolean {
  return authorization.expiresAt.getTime() <= now.getTime();
}

export class DeviceCodeInvalid extends Error {
  constructor() {
    super('Invalid device code');
  }
}
export class DeviceUserCodeInvalid extends Error {
  constructor() {
    super('Invalid user code');
  }
}
export class DeviceUserCodeNotFound extends Error {
  constructor() {
    super('Unknown user code');
  }
}
export class DeviceAuthorizationPending extends Error {
  constructor(readonly intervalMs: number) {
    super('Authorization pending');
  }
}
export class DeviceAuthorizationSlowDown extends Error {
  constructor(readonly intervalMs: number) {
    super('Polling too fast');
  }
}
export class DeviceAuthorizationDenied extends Error {
  constructor() {
    super('Authorization denied');
  }
}
export class DeviceAuthorizationExpired extends Error {
  constructor() {
    super('Authorization expired');
  }
}
/** The approval was claimed already; plaintext credentials are never re-issued, so re-authorize. */
export class DeviceAuthorizationConsumed extends Error {
  constructor() {
    super('Authorization already used');
  }
}
export class DeviceAuthorizationNotDecidable extends Error {
  constructor(readonly reason: 'expired' | 'already_decided') {
    super(`Authorization is ${reason}`);
  }
}
export class RequestThrottled extends Error {
  constructor(readonly retryAfterSeconds: number) {
    super('Too many requests');
  }
}
