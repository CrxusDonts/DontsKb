import 'reflect-metadata';

import { Body, Controller, Module, Post, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { configureHttpApplication } from '../../src/main';
import { AUTH_INSTANCE } from '../../src/modules/identity/infrastructure/auth';
import { listenTestHttpApp } from '../support/http-testing';

@Controller('documents')
class JsonBodyProbeController {
  @Post()
  create(@Body() body: { content: string }): { size: number } {
    return { size: body.content.length };
  }
}

@Module({
  controllers: [JsonBodyProbeController],
  providers: [
    {
      provide: AUTH_INSTANCE,
      useValue: { handler: async () => new Response(null, { status: 204 }) },
    },
  ],
})
class JsonBodyProbeModule {}

describe('configureHttpApplication JSON body limit', () => {
  let app: INestApplication;

  beforeEach(async () => {
    const module = await Test.createTestingModule({ imports: [JsonBodyProbeModule] }).compile();
    app = module.createNestApplication({ bodyParser: false });
    configureHttpApplication(app);
    await listenTestHttpApp(app);
  });

  afterEach(async () => {
    await app?.close();
  });

  it('accepts an ordinary editor document larger than the Express 100 KiB default', async () => {
    const content = 'x'.repeat(150 * 1024);

    await request(app.getHttpServer())
      .post('/api/v1/documents')
      .send({ content })
      .expect(201)
      .expect(({ body }) => expect(body).toEqual({ size: content.length }));
  });

  it('rejects JSON larger than 2 MiB with RFC9457 problem details', async () => {
    const content = 'x'.repeat(2 * 1024 * 1024);

    await request(app.getHttpServer())
      .post('/api/v1/documents')
      .send({ content })
      .expect(413)
      .expect('content-type', /application\/problem\+json/)
      .expect(({ body }) =>
        expect(body).toMatchObject({
          type: 'https://dontskb.local/problems/request-body-too-large',
          title: 'Request body too large',
          status: 413,
          code: 'REQUEST_BODY_TOO_LARGE',
        }),
      );
  });

  it('does not expose the legacy Better Auth runtime handler', async () => {
    await request(app.getHttpServer()).post('/api/auth/probe').send({}).expect(404);
  });
});
