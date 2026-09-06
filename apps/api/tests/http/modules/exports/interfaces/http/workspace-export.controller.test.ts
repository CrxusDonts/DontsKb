import type { ActorContext } from '@dontskb/shared';
import type { INestApplication } from '@nestjs/common';
import { Scope, UnauthorizedException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';

import { ACTOR_CONTEXT } from '../../../../../../src/modules/knowledge/knowledge.tokens';
import { ExportTooLargeError, WorkspaceExportService } from '../../../../../../src/modules/exports/application/workspace-export-service';
import { ExportProblemDetailsFilter } from '../../../../../../src/modules/exports/interfaces/http/export-problem-details.filter';
import { WorkspaceExportController } from '../../../../../../src/modules/exports/interfaces/http/workspace-export.controller';

const actor = {
  userId: '00000000-0000-4000-8000-000000000001',
  workspaceId: '00000000-0000-4000-8000-000000000002',
} as ActorContext;

async function createApp(service: Pick<WorkspaceExportService, 'create'>, authenticated = true): Promise<INestApplication> {
  const module = await Test.createTestingModule({
    controllers: [WorkspaceExportController],
    providers: [
      ExportProblemDetailsFilter,
      { provide: WorkspaceExportService, useValue: service },
      {
        provide: ACTOR_CONTEXT,
        scope: Scope.REQUEST,
        useFactory: () => {
          if (!authenticated) throw new UnauthorizedException();
          return actor;
        },
      },
    ],
  }).compile();
  const app = module.createNestApplication();
  app.setGlobalPrefix('api/v1');
  await app.init();
  return app;
}

describe('WorkspaceExportController', () => {
  let app: INestApplication | undefined;

  afterEach(async () => app?.close());

  it('returns an authenticated ZIP download with no-store and attachment metadata', async () => {
    const bytes = Uint8Array.of(0x50, 0x4b, 0x05, 0x06);
    app = await createApp({ create: async () => ({ filename: 'dontskb-export-2026-09-07.zip', bytes }) });

    const response = await request(app.getHttpServer())
      .get('/api/v1/exports/workspace')
      .buffer(true)
      .parse((incoming, callback) => {
        const chunks: Buffer[] = [];
        incoming.on('data', chunk => chunks.push(Buffer.from(chunk)));
        incoming.on('end', () => callback(null, Buffer.concat(chunks)));
      })
      .expect(200)
      .expect('content-type', /application\/zip/)
      .expect('cache-control', 'no-store')
      .expect('content-disposition', 'attachment; filename="dontskb-export-2026-09-07.zip"');
    expect(response.body).toEqual(Buffer.from(bytes));
  });

  it('returns 401 when no authenticated actor is available', async () => {
    app = await createApp({ create: async () => { throw new Error('must not run'); } }, false);

    await request(app.getHttpServer()).get('/api/v1/exports/workspace').expect(401);
  });

  it('returns stable RFC9457 details when the archive crosses the limit', async () => {
    app = await createApp({ create: async () => { throw new ExportTooLargeError(); } });

    await request(app.getHttpServer())
      .get('/api/v1/exports/workspace')
      .expect(413)
      .expect('content-type', /application\/problem\+json/)
      .expect(({ body }) => expect(body).toMatchObject({
        type: 'https://dontskb.local/problems/export-too-large',
        title: 'Export too large',
        status: 413,
        code: 'EXPORT_TOO_LARGE',
      }));
  });
});
