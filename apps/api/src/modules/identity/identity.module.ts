import type { ActorContext } from '@dontskb/shared';
import { Module, Scope, UnauthorizedException } from '@nestjs/common';
import { REQUEST } from '@nestjs/core';

import { createDatabaseClient } from '../../db/client';
import { DatabaseConnection, type ManagedDatabaseClient } from '../knowledge/infrastructure/database-connection';
import { ACTOR_CONTEXT, DATABASE_CLIENT } from '../knowledge/knowledge.tokens';
import { createAuth, AUTH_INSTANCE, type AppAuth } from './infrastructure/auth';
import type { ActorContextRequest } from './interfaces/http/actor-context.decorator';
import { AuthMiddleware } from './interfaces/http/auth.middleware';

@Module({
  providers: [
    {
      provide: DATABASE_CLIENT,
      useFactory: (): ManagedDatabaseClient => createDatabaseClient(
        process.env.DATABASE_URL ?? 'postgres://localhost/dontskb',
      ),
    },
    DatabaseConnection,
    {
      provide: AUTH_INSTANCE,
      inject: [DatabaseConnection],
      useFactory: (databaseConnection: DatabaseConnection): AppAuth => createAuth(databaseConnection.db),
    },
    AuthMiddleware,
    {
      provide: ACTOR_CONTEXT,
      scope: Scope.REQUEST,
      inject: [REQUEST],
      useFactory: (request: ActorContextRequest): ActorContext => {
        if (request.actorContext === undefined) {
          throw new UnauthorizedException();
        }
        return request.actorContext;
      },
    },
  ],
  exports: [ACTOR_CONTEXT, AUTH_INSTANCE, AuthMiddleware, DatabaseConnection, DATABASE_CLIENT],
})
export class IdentityModule {}
