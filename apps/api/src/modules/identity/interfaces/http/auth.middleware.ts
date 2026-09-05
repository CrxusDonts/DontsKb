import type { ActorContext, UserId, WorkspaceId } from '@dontskb/shared';
import { Inject, Injectable, type NestMiddleware, UnauthorizedException } from '@nestjs/common';
import { fromNodeHeaders } from 'better-auth/node';
import { eq } from 'drizzle-orm';
import type { NextFunction, Response } from 'express';

import { workspaceMembers } from '../../../../db/schema';
import { DatabaseConnection } from '../../../knowledge/infrastructure/database-connection';
import { AUTH_INSTANCE, type AppAuth } from '../../infrastructure/auth';
import type { ActorContextRequest } from './actor-context.decorator';

@Injectable()
export class AuthMiddleware implements NestMiddleware {
  constructor(
    @Inject(AUTH_INSTANCE) private readonly auth: AppAuth,
    @Inject(DatabaseConnection) private readonly databaseConnection: DatabaseConnection,
  ) {}

  async use(request: ActorContextRequest, _response: Response, next: NextFunction): Promise<void> {
    try {
      const session = await this.auth.api.getSession({
        headers: fromNodeHeaders(request.headers),
      });

      if (session === null) {
        next(new UnauthorizedException());
        return;
      }

      const membership = await this.databaseConnection.db
        .select({ workspaceId: workspaceMembers.workspaceId })
        .from(workspaceMembers)
        .where(eq(workspaceMembers.userId, session.user.id))
        .limit(1);
      const workspaceId = membership[0]?.workspaceId;
      if (workspaceId === undefined) {
        next(new UnauthorizedException());
        return;
      }

      request.actorContext = {
        userId: session.user.id as UserId,
        workspaceId: workspaceId as WorkspaceId,
      } satisfies ActorContext;
      next();
    } catch (error) {
      next(error);
    }
  }
}
