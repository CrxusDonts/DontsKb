import type { ActorContext } from '@dontskb/shared';
import { Module, Scope, UnauthorizedException } from '@nestjs/common';
import { REQUEST } from '@nestjs/core';

import { DatabaseConnection } from '../../db/database-connection';
import { DatabaseModule } from '../../db/database.module';
import { ACTOR_CONTEXT } from './identity.tokens';
import { AuthService } from './application/auth-service';
import { DeviceAuthorizationService } from './application/device-authorization-service';
import { DrizzleAuthSessionRepository } from './infrastructure/drizzle-auth-session-repository';
import { DrizzleDeviceAuthorizationRepository } from './infrastructure/drizzle-device-authorization-repository';
import { JwtAccessTokens } from './infrastructure/jwt-access-tokens';
import { LoginThrottle } from './infrastructure/login-throttle';
import { PasswordCredentials } from './infrastructure/password-credentials';
import { RequestThrottle } from './infrastructure/request-throttle';
import { resolveAuthOrigin } from './infrastructure/auth';
import { AuthController } from './interfaces/http/auth.controller';
import { DeviceAuthController } from './interfaces/http/device.controller';
import type { ActorContextRequest } from './interfaces/http/actor-context.decorator';
import { AuthMiddleware } from './interfaces/http/auth.middleware';

@Module({
  imports: [DatabaseModule],
  controllers: [AuthController, DeviceAuthController],
  providers: [
    {
      provide: AuthService,
      inject: [DatabaseConnection],
      useFactory: (connection: DatabaseConnection): AuthService =>
        new AuthService(
          new PasswordCredentials(connection.db),
          new DrizzleAuthSessionRepository(connection.db),
          new JwtAccessTokens({ secret: process.env.JWT_SECRET, origin: process.env.APP_ORIGIN }),
        ),
    },
    {
      provide: DeviceAuthorizationService,
      inject: [DatabaseConnection],
      useFactory: (connection: DatabaseConnection): DeviceAuthorizationService =>
        new DeviceAuthorizationService(
          new DrizzleDeviceAuthorizationRepository(connection.db),
          new DrizzleAuthSessionRepository(connection.db),
          new JwtAccessTokens({ secret: process.env.JWT_SECRET, origin: process.env.APP_ORIGIN }),
          resolveAuthOrigin({ nodeEnv: process.env.NODE_ENV, appOrigin: process.env.APP_ORIGIN }),
        ),
    },
    { provide: LoginThrottle, useFactory: () => new LoginThrottle() },
    { provide: RequestThrottle, useFactory: () => new RequestThrottle() },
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
  exports: [ACTOR_CONTEXT, AuthService, DeviceAuthorizationService, AuthMiddleware],
})
export class IdentityModule {}
