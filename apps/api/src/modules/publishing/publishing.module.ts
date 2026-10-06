import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../db/database.module';
import { DatabaseConnection } from '../../db/database-connection';
import { AssetsModule } from '../assets/assets.module';
import { IdentityModule } from '../identity/identity.module';
import { PublishingService } from './application/publishing-service';
import { DrizzlePublishingStore } from './infrastructure/drizzle-publishing-store';
import { BlogController } from './interfaces/http/blog.controller';
import { PublicBlogController } from './interfaces/http/public-blog.controller';

export function blogOrigin(value: string | undefined, appOrigin: string | undefined): string | null {
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('BLOG_ORIGIN must be an absolute HTTP(S) origin.');
  }
  if (
    !['https:', 'http:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    url.origin === (appOrigin ? new URL(appOrigin).origin : null)
  )
    throw new Error('BLOG_ORIGIN must be a separate HTTP(S) origin.');
  if (
    process.env.NODE_ENV === 'production' &&
    (!process.env.BLOG_HOST ||
      process.env.BLOG_HOST !== url.hostname ||
      (appOrigin && new URL(appOrigin).hostname === url.hostname) ||
      url.protocol !== 'https:')
  )
    throw new Error('Production blog requires HTTPS, a separate domain, and matching BLOG_HOST.');
  return url.origin;
}
@Module({
  imports: [DatabaseModule, IdentityModule, AssetsModule],
  controllers: [BlogController, PublicBlogController],
  providers: [
    {
      provide: PublishingService,
      inject: [DatabaseConnection],
      useFactory: (connection: DatabaseConnection) =>
        new PublishingService(
          new DrizzlePublishingStore(connection.db),
          blogOrigin(process.env.BLOG_ORIGIN, process.env.APP_ORIGIN),
          process.env.APP_ORIGIN ?? 'http://localhost:3000',
        ),
    },
  ],
})
export class PublishingModule {}
