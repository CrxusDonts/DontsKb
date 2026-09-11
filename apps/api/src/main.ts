import 'reflect-metadata';

import { pathToFileURL } from 'node:url';

import { type INestApplication, RequestMethod } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';

import { AppModule } from './app.module';

export function configureHttpApplication(app: INestApplication): void {
  const expressApp = app.getHttpAdapter().getInstance() as Express;
  expressApp.use('/api/v1/auth', (_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  });
  expressApp.use(express.json({ limit: '2mb' }));
  expressApp.use((error: unknown, _request: Request, response: Response, next: NextFunction) => {
    if (typeof error === 'object' && error !== null && 'type' in error && error.type === 'entity.parse.failed') {
      response.status(400).type('application/problem+json').json({
        type: 'https://dontskb.local/problems/invalid-request',
        title: 'Invalid request',
        status: 400,
        code: 'INVALID_REQUEST',
        detail: 'Invalid JSON request body.',
      });
      return;
    }
    if (typeof error === 'object' && error !== null && 'type' in error && error.type === 'entity.too.large') {
      response.status(413).type('application/problem+json').json({
        type: 'https://dontskb.local/problems/request-body-too-large',
        title: 'Request body too large',
        status: 413,
        code: 'REQUEST_BODY_TOO_LARGE',
        detail: 'The JSON request body exceeds the 2 MiB limit.',
      });
      return;
    }
    next(error);
  });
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
