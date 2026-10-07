import type { Storage } from '@earendil-works/pi-durable';
import type { DatabaseClient } from '../../../db/client';
import type { PiStorageProvider } from './pi-agent-engine';
import { PiPostgresStorage, type PiStorageOwner } from './pi-postgres-storage';

export class PiPostgresStorageProvider implements PiStorageProvider {
  constructor(private readonly db: DatabaseClient) {}

  open(conversationId: string, owner: PiStorageOwner, checkOwner: () => Promise<void>): Promise<Storage> {
    return PiPostgresStorage.open(this.db, conversationId, owner, checkOwner);
  }
}
