import { Controller, Get, Inject, Logger, ServiceUnavailableException } from '@nestjs/common';
import { sql } from 'drizzle-orm';

import { DatabaseConnection } from './modules/knowledge/infrastructure/database-connection';

@Controller('health')
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(@Inject(DatabaseConnection) private readonly database: DatabaseConnection) {}

  @Get('live')
  live(): { status: 'ok' } {
    return { status: 'ok' };
  }

  @Get('ready')
  async ready(): Promise<{ status: 'ok' }> {
    try {
      await this.database.db.execute(sql`select 1`);
      return { status: 'ok' };
    } catch (error) {
      this.logger.error('Database readiness check failed.', error instanceof Error ? error.stack : undefined);
      throw new ServiceUnavailableException('Database is unavailable.');
    }
  }
}
