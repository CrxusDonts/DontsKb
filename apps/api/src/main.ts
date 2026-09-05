import 'reflect-metadata';

import { pathToFileURL } from 'node:url';

import { type INestApplication, RequestMethod } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { toNodeHandler } from 'better-auth/node';
import express, { type Express } from 'express';

import { AppModule } from './app.module';
import { AUTH_INSTANCE, type AppAuth } from './modules/identity/infrastructure/auth';

export function configureHttpApplication(app: INestApplication): void {
  const expressApp = app.getHttpAdapter().getInstance() as Express;
  expressApp.all('/api/auth/*splat', toNodeHandler(app.get<AppAuth>(AUTH_INSTANCE)));
  expressApp.use(express.json());
  app.setGlobalPrefix('api/v1', {
    exclude: [
      { path: 'health/live', method: RequestMethod.GET },
      { path: 'health/ready', method: RequestMethod.GET },
    ],
  });
}

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  configureHttpApplication(app);
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3000);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void bootstrap();
}
