import 'reflect-metadata';

import { writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';

import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

import { AppModule } from '../src/app.module';
import { configureHttpApplication } from '../src/main';

const openapiPath = join(import.meta.dirname, '../../../packages/api-client/openapi.json');

try {
  // Only this offline schema-generation process receives ephemeral configuration.
  // The server entry point always requires explicit runtime secrets and origin.
  process.env.JWT_SECRET ??= randomBytes(32).toString('base64url');
  process.env.APP_ORIGIN ??= 'http://localhost:3000';
  const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  configureHttpApplication(app);

  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('DontsKb API')
      .setVersion('1.0.0')
      .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' })
      .addBearerAuth(
        {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'opaque',
          description: 'Opaque refresh credential; use only for refresh and logout.',
        },
        'refreshToken',
      )
      .addSecurityRequirements('bearer')
      .build(),
  );
  for (const path of [
    '/api/v1/auth/login',
    '/api/v1/auth/device/authorize',
    '/api/v1/auth/device/token',
    '/health/live',
    '/health/ready',
  ]) {
    const operation = document.paths[path]?.post ?? document.paths[path]?.get;
    if (operation) operation.security = [];
  }

  await writeFile(openapiPath, `${JSON.stringify(document, null, 2)}\n`);
  await app.close();
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
