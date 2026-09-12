import { Module } from '@nestjs/common';
import { createDatabaseClient } from './client';
import { DatabaseConnection, type ManagedDatabaseClient } from './database-connection';
import { DATABASE_CLIENT } from './database.tokens';

@Module({
  providers: [
    {
      provide: DATABASE_CLIENT,
      useFactory: (): ManagedDatabaseClient =>
        createDatabaseClient(process.env.DATABASE_URL ?? 'postgres://localhost/dontskb'),
    },
    DatabaseConnection,
  ],
  exports: [DATABASE_CLIENT, DatabaseConnection],
})
export class DatabaseModule {}
