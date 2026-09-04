import { Module, type MiddlewareConsumer, type NestModule, RequestMethod } from '@nestjs/common';

import { IdentityModule } from './modules/identity/identity.module';
import { AuthMiddleware } from './modules/identity/interfaces/http/auth.middleware';
import { KnowledgeModule } from './modules/knowledge/knowledge.module';

@Module({
  imports: [IdentityModule, KnowledgeModule],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(AuthMiddleware)
      .forRoutes({ path: '*splat', method: RequestMethod.ALL });
  }
}
