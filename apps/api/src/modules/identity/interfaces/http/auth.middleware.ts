import type { ActorContext, UserId, WorkspaceId } from '@dontskb/shared';
import { Inject, Injectable, type NestMiddleware } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { NextFunction, Response } from 'express';

import { workspaceMembers } from '../../../../db/schema';
import { DatabaseConnection } from '../../../knowledge/infrastructure/database-connection';
import { AuthService } from '../../application/auth-service';
import { InvalidCredentials } from '../../domain/auth-session';
import { bearerToken, sendAuthProblem } from './auth-problem-details.filter';
import type { ActorContextRequest } from './actor-context.decorator';

@Injectable()
export class AuthMiddleware implements NestMiddleware {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(DatabaseConnection) private readonly databaseConnection: DatabaseConnection,
  ) {}

  async use(request: ActorContextRequest, response: Response, next: NextFunction): Promise<void> {
    try {
      const identity = await this.auth.authenticateIdentity(bearerToken(request.headers.authorization));
      const userId = identity.userId;
      request.authSessionId = identity.sessionId;

      const membership = await this.databaseConnection.db
        .select({ workspaceId: workspaceMembers.workspaceId })
        .from(workspaceMembers)
        .where(eq(workspaceMembers.userId, userId))
        .limit(1);
      const workspaceId = membership[0]?.workspaceId;
      if (workspaceId === undefined) {
        throw new InvalidCredentials();
      }

      request.actorContext = {
        userId: userId as UserId,
        workspaceId: workspaceId as WorkspaceId,
      } satisfies ActorContext;
      next();
    } catch (error) {
      sendAuthProblem(error, response);
    }
  }
}
