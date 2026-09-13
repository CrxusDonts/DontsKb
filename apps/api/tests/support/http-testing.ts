import type { ActorContext } from '@dontskb/shared';
import { Scope, UnauthorizedException, type INestApplication } from '@nestjs/common';
import { REQUEST } from '@nestjs/core';

import { InvalidCredentials } from '../../src/modules/identity/domain/auth-session';
import { AuthMiddleware } from '../../src/modules/identity/interfaces/http/auth.middleware';
import { ACTOR_CONTEXT } from '../../src/modules/identity/identity.tokens';

export const testActor = {
  userId: '00000000-0000-4000-8000-000000000001',
  workspaceId: '00000000-0000-4000-8000-000000000002',
} as ActorContext;

export function requestActorProvider() {
  return {
    provide: ACTOR_CONTEXT,
    scope: Scope.REQUEST,
    inject: [REQUEST],
    useFactory: (req: { actorContext: ActorContext }) => req.actorContext,
  };
}

export function staticActorProvider(actor: ActorContext, authenticated = true) {
  return {
    provide: ACTOR_CONTEXT,
    scope: Scope.REQUEST,
    useFactory: () => {
      if (!authenticated) throw new UnauthorizedException();
      return actor;
    },
  };
}

export function createTestAuthMiddleware(actor: ActorContext = testActor) {
  const auth = {
    authenticateIdentity: async (token: string) => {
      if (token !== 'test-access') throw new InvalidCredentials();
      return { userId: actor.userId, sessionId: '00000000-0000-4000-8000-000000000005' };
    },
  };
  const database = {
    db: {
      select: () => ({
        from: () => ({ where: () => ({ limit: async () => [{ workspaceId: actor.workspaceId }] }) }),
      }),
    },
  };
  return new AuthMiddleware(auth as never, database as never);
}

export function installTestAuth(app: INestApplication, actor: ActorContext = testActor) {
  const middleware = createTestAuthMiddleware(actor);
  app.use(middleware.use.bind(middleware));
  app.setGlobalPrefix('api/v1');
}

export async function listenTestHttpApp(app: INestApplication) {
  await app.listen(0, '127.0.0.1');
}
