import { type Session, StorageBackedSession } from '@earendil-works/pi-agent-core';
import type { DatabaseClient } from '../../../db/client';
import type { PiSessionProvider } from './pi-agent-engine';
import { PI_STORAGE_VERSION, PiPostgresStorage } from './pi-postgres-storage';

export class PiPostgresSessionProvider implements PiSessionProvider {
  constructor(private readonly db: DatabaseClient) {}

  async open(
    conversationId: string,
    owner: { runId: string; leaseOwner: string; fencingToken: number },
    checkOwner: () => Promise<void>,
  ): Promise<Session> {
    const storage = await PiPostgresStorage.open(this.db, conversationId, owner, checkOwner);
    return new StorageBackedSession(
      {
        id: conversationId,
        createdAt: Date.now(),
        storageVersion: PI_STORAGE_VERSION,
      },
      storage,
    );
  }
}
