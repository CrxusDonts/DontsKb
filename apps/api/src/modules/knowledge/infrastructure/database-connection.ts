import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';

import type { DatabaseClient } from '../../../db/client';
import { DATABASE_CLIENT } from '../knowledge.tokens';

export type ManagedDatabaseClient = {
  db: DatabaseClient;
  close(): Promise<void>;
};

@Injectable()
export class DatabaseConnection implements OnApplicationShutdown {
  constructor(@Inject(DATABASE_CLIENT) private readonly client: ManagedDatabaseClient) {}

  get db(): DatabaseClient {
    return this.client.db;
  }

  async onApplicationShutdown(): Promise<void> {
    await this.client.close();
  }
}
