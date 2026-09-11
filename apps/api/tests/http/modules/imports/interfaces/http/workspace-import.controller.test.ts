import type { ActorContext } from '@dontskb/shared';
import type { INestApplication } from '@nestjs/common';
import { Scope, UnauthorizedException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  ImportArchiveInvalidError,
  MAX_IMPORT_INPUT_BYTES,
} from '../../../../../../src/modules/imports/application/workspace-import-parser';
import { WorkspaceImportService } from '../../../../../../src/modules/imports/application/workspace-import-service';
import { ImportProblemDetailsFilter } from '../../../../../../src/modules/imports/interfaces/http/import-problem-details.filter';
import { WorkspaceImportController } from '../../../../../../src/modules/imports/interfaces/http/workspace-import.controller';
import { ACTOR_CONTEXT } from '../../../../../../src/modules/knowledge/knowledge.tokens';

const actor = {
  userId: '00000000-0000-4000-8000-000000000001',
  workspaceId: '00000000-0000-4000-8000-000000000002',
} as ActorContext;

async function createApp(
  service: Pick<WorkspaceImportService, 'preview' | 'commit'>,
  authenticated = true,
): Promise<INestApplication> {
  const module = await Test.createTestingModule({
    controllers: [WorkspaceImportController],
    providers: [
      ImportProblemDetailsFilter,
      { provide: WorkspaceImportService, useValue: service },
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

describe('WorkspaceImportController', () => {
  let app: INestApplication | undefined;

  afterEach(async () => app?.close());

  it('accepts repeated multipart files fields for preview and maps the stable response', async () => {
    const preview = vi.fn(async () => ({
      documents: [{ path: 'first', title: 'first', parentPath: null, tags: [] }],
      assetCount: 0,
      warnings: [],
    }));
    app = await createApp({ preview, commit: vi.fn() } as never);

    await request(app.getHttpServer())
      .post('/api/v1/imports/preview')
      .attach('files', Buffer.from('# first'), { filename: 'first.md', contentType: 'text/markdown' })
      .attach('files', Buffer.from('# second'), { filename: 'second.md', contentType: 'text/markdown' })
      .expect(200)
      .expect('cache-control', 'no-store')
      .expect(({ body }) =>
        expect(body).toEqual({
          documents: [{ path: 'first', title: 'first', parentPath: null, tags: [] }],
          assetCount: 0,
          warnings: [],
        }),
      );
    expect(preview).toHaveBeenCalledWith(actor, [
      expect.objectContaining({ filename: 'first.md', mimeType: 'text/markdown', bytes: expect.any(Uint8Array) }),
      expect.objectContaining({ filename: 'second.md', mimeType: 'text/markdown', bytes: expect.any(Uint8Array) }),
    ]);
  });

  it('creates an import only on the explicit workspace endpoint', async () => {
    const commit = vi.fn(async () => ({
      documents: [{ id: '00000000-0000-4000-8000-000000000010', title: 'first', path: 'first' }],
      warnings: [],
    }));
    app = await createApp({ preview: vi.fn(), commit } as never);

    await request(app.getHttpServer())
      .post('/api/v1/imports/workspace')
      .attach('files', Buffer.from('# first'), { filename: 'first.md', contentType: 'text/markdown' })
      .expect(201)
      .expect(({ body }) => expect(body.documents[0].title).toBe('first'));
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('rejects the aggregate multipart body while buffering instead of accepting many per-file limits', async () => {
    const preview = vi.fn();
    app = await createApp({ preview, commit: vi.fn() } as never);
    const halfPlusOne = Buffer.alloc(Math.floor(MAX_IMPORT_INPUT_BYTES / 2) + 1, 0x61);

    await request(app.getHttpServer())
      .post('/api/v1/imports/preview')
      .attach('files', halfPlusOne, { filename: 'one.md', contentType: 'text/markdown' })
      .attach('files', halfPlusOne, { filename: 'two.md', contentType: 'text/markdown' })
      .expect(413)
      .expect('content-type', /application\/problem\+json/)
      .expect(({ body }) => expect(body).toMatchObject({ code: 'IMPORT_TOO_LARGE', status: 413 }));
    expect(preview).not.toHaveBeenCalled();
  });

  it('accepts exactly the documented maximum of 100 direct Markdown files', async () => {
    const preview = vi.fn(async (_actor: ActorContext, files: unknown[]) => ({
      documents: [],
      assetCount: 0,
      warnings: [{ path: 'count', message: String(files.length) }],
    }));
    app = await createApp({ preview, commit: vi.fn() } as never);
    let call = request(app.getHttpServer()).post('/api/v1/imports/preview');
    for (let index = 0; index < 100; index += 1) {
      call = call.attach('files', Buffer.from(`# ${index}`), { filename: `${index}.md`, contentType: 'text/markdown' });
    }

    await call.expect(200).expect(({ body }) => expect(body.warnings).toEqual([{ path: 'count', message: '100' }]));
    expect(preview).toHaveBeenCalledTimes(1);
  });

  it('returns stable problem details for missing files and invalid archives', async () => {
    const invalid = async () => {
      throw new ImportArchiveInvalidError('bad archive');
    };
    app = await createApp({ preview: invalid, commit: invalid } as never);

    await request(app.getHttpServer())
      .post('/api/v1/imports/preview')
      .expect(400)
      .expect(({ body }) => expect(body).toMatchObject({ code: 'IMPORT_FILES_REQUIRED' }));
    await request(app.getHttpServer())
      .post('/api/v1/imports/preview')
      .attach('files', Buffer.from('bad'), { filename: 'bad.zip', contentType: 'application/zip' })
      .expect(422)
      .expect(({ body }) => expect(body).toMatchObject({ code: 'IMPORT_INVALID', detail: 'bad archive' }));
    await request(app.getHttpServer())
      .post('/api/v1/imports/workspace')
      .attach('files', Buffer.from('bad'), { filename: 'bad.zip', contentType: 'application/zip' })
      .expect(422)
      .expect(({ body }) => expect(body).toMatchObject({ code: 'IMPORT_INVALID', detail: 'bad archive' }));
  });

  it('requires an authenticated actor before import work', async () => {
    const service = { preview: vi.fn(), commit: vi.fn() };
    app = await createApp(service as never, false);

    await request(app.getHttpServer())
      .post('/api/v1/imports/preview')
      .attach('files', Buffer.from('# first'), { filename: 'first.md', contentType: 'text/markdown' })
      .expect(401);
    expect(service.preview).not.toHaveBeenCalled();
  });
});
