import { AgentModule } from './modules/agent/agent.module';
import { SettingsModule } from './modules/settings/settings.module';
import { Module, type MiddlewareConsumer, type NestModule, RequestMethod } from '@nestjs/common';

import { HealthController } from './health.controller';
import { IdentityModule } from './modules/identity/identity.module';
import { AuthMiddleware } from './modules/identity/interfaces/http/auth.middleware';
import { KnowledgeModule } from './modules/knowledge/knowledge.module';
import { SearchModule } from './modules/search/search.module';
import { AssetsModule } from './modules/assets/assets.module';
import { ExportsModule } from './modules/exports/exports.module';
import { ImportsModule } from './modules/imports/imports.module';
import { DatabaseModule } from './db/database.module';
import { CapturesModule } from './modules/captures/captures.module';

@Module({
  imports: [
    DatabaseModule,
    AgentModule,
    SettingsModule,
    IdentityModule,
    AssetsModule,
    ExportsModule,
    ImportsModule,
    KnowledgeModule,
    SearchModule,
    CapturesModule,
  ],
  controllers: [HealthController],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(AuthMiddleware)
      .exclude(
        { path: 'auth/login', method: RequestMethod.POST },
        { path: 'auth/refresh', method: RequestMethod.POST },
        { path: 'auth/logout', method: RequestMethod.POST },
        { path: 'auth/device/authorize', method: RequestMethod.POST },
        { path: 'auth/device/token', method: RequestMethod.POST },
        { path: 'health/live', method: RequestMethod.GET },
        { path: 'health/ready', method: RequestMethod.GET },
      )
      .forRoutes({ path: '*splat', method: RequestMethod.ALL });
  }
}
