import type { AuthSession } from '../domain/auth-session';
import type { RefreshCredential } from './auth-ports';
import type { DeviceAuthorization } from '../domain/device-authorization';

export interface DeviceAuthorizationGrant {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  verificationUriComplete: string;
  expiresIn: number;
  interval: number;
}

export interface DeviceAuthorizationInspection {
  displayName: string;
  status: 'pending' | 'approved' | 'denied' | 'consumed';
  createdAt: Date;
  expiresAt: Date;
}

export interface DeviceAuthorizationDecision {
  status: 'approved' | 'denied';
}

export interface DeviceClaimInput {
  deviceCodeDigest: string;
  userId: string;
  workspaceId: string;
  sessionId: string;
  credential: Omit<RefreshCredential, 'sessionId'>;
  now: Date;
}

export type DeviceClaimResult =
  | { outcome: 'claimed'; session: AuthSession; displayName: string }
  /** Lost a race against a concurrent claim or the record moved on; never re-issue credentials. */
  | { outcome: 'not_claimable' }
  /** The approver lost workspace membership between decision and claim. */
  | { outcome: 'membership_missing' };

export interface DeviceAuthorizationRepository {
  create(authorization: DeviceAuthorization): Promise<void>;
  findByDeviceCodeDigest(digest: string): Promise<DeviceAuthorization | null>;
  findByUserCodeDigest(digest: string): Promise<DeviceAuthorization | null>;
  /** Records the latest poll and the interval guidance; idempotent per authorization. */
  markPolled(id: string, at: Date, pollIntervalMs: number): Promise<void>;
  /** Grants or refuses a still-pending, unexpired authorization; returns false when it raced. */
  decide(
    id: string,
    decision: 'allow' | 'deny',
    actor: { userId: string; workspaceId: string },
    now: Date,
  ): Promise<boolean>;
  /** Locks the authorization row, re-checks status/expiry/membership, and creates the CLI session,
   * first refresh credential and the consumed marker in one transaction. Concurrent claims succeed once. */
  claimApproved(input: DeviceClaimInput): Promise<DeviceClaimResult>;
  /** Bounded opportunistic cleanup of terminal or expired records. Returns the number removed. */
  cleanupTerminated(before: Date, limit: number): Promise<number>;
}
