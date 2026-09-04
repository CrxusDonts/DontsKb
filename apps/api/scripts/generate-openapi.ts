import 'reflect-metadata';

import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

import { AppModule } from '../src/app.module';

const openapiPath = join(import.meta.dirname, '../../../packages/api-client/openapi.json');

try {
  const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  app.setGlobalPrefix('api/v1');

  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder().setTitle('DontsKb API').setVersion('1.0.0').build(),
  );

  await writeFile(openapiPath, `${JSON.stringify(document, null, 2)}\n`);
  await app.close();
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
