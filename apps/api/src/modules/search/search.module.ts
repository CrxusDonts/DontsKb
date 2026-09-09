import { Module } from '@nestjs/common';

import { IdentityModule } from '../identity/identity.module';
import { DatabaseConnection } from '../knowledge/infrastructure/database-connection';
import { ProblemDetailsFilter } from '../knowledge/interfaces/http/problem-details.filter';
import { SearchService } from './application/search-service';
import type { SearchPort } from './application/search-port';
import { PostgresSearchAdapter } from './infrastructure/postgres-search-adapter';
import { SearchController } from './interfaces/http/search.controller';
import { SEARCH_PORT } from './search.tokens';

export { SEARCH_PORT } from './search.tokens';

@Module({
  imports: [IdentityModule],
  exports: [SearchService],
  controllers: [SearchController],
  providers: [
    ProblemDetailsFilter,
    {
      provide: SEARCH_PORT,
      inject: [DatabaseConnection],
      useFactory: (databaseConnection: DatabaseConnection): SearchPort => (
        new PostgresSearchAdapter(databaseConnection.db)
      ),
    },
    {
      provide: SearchService,
      inject: [SEARCH_PORT],
      useFactory: (searchPort: SearchPort) => new SearchService(searchPort),
    },
  ],
})
export class SearchModule {}
