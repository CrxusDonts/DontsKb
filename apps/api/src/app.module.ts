import { type MiddlewareConsumer, Module, type NestModule, RequestMethod } from '@nestjs/common';
import { DatabaseModule } from './db/database.module';
import { HealthController } from './health.controller';
import { AgentModule } from './modules/agent/agent.module';
import { AssetsModule } from './modules/assets/assets.module';
import { CapturesModule } from './modules/captures/captures.module';
import { ExportsModule } from './modules/exports/exports.module';
import { IdentityModule } from './modules/identity/identity.module';
import { AuthMiddleware } from './modules/identity/interfaces/http/auth.middleware';
import { ImportsModule } from './modules/imports/imports.module';
import { KnowledgeModule } from './modules/knowledge/knowledge.module';
import { PUBLIC_BLOG_GET_PATHS } from './modules/publishing/interfaces/http/public-blog-routes';
import { PublishingModule } from './modules/publishing/publishing.module';
import { SearchModule } from './modules/search/search.module';
import { SettingsModule } from './modules/settings/settings.module';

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
    PublishingModule,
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
        ...PUBLIC_BLOG_GET_PATHS.map(path => ({ path, method: RequestMethod.GET })),
      )
      .forRoutes({ path: '*splat', method: RequestMethod.ALL });
  }
}
