import type { ActorContext } from '@dontskb/shared';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NavigationService } from '../../../../../../src/modules/knowledge/application/navigation-service';
import { NavigationController } from '../../../../../../src/modules/knowledge/interfaces/http/navigation.controller';
import { ACTOR_CONTEXT } from '../../../../../../src/modules/identity/identity.tokens';
import { listenTestHttpApp } from '../../../../../support/http-testing';
const actor = { userId: randomUUID(), workspaceId: randomUUID() } as ActorContext;
describe('navigation HTTP', () => {
  let app: INestApplication;
  const repository = { list: vi.fn(), update: vi.fn() };
  beforeEach(async () => {
    repository.list.mockResolvedValue({ favorites: [], recent: [] });
    repository.update.mockResolvedValue(true);
    const module = await Test.createTestingModule({
      controllers: [NavigationController],
      providers: [
        { provide: ACTOR_CONTEXT, useValue: actor },
        { provide: NavigationService, useValue: new NavigationService(repository) },
      ],
    }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await listenTestHttpApp(app);
  });
  afterEach(async () => {
    await app.close();
    vi.clearAllMocks();
  });
  it('validates favorite input and UUIDs; returns no content for successful mutations', async () => {
    const id = randomUUID();
    await request(app.getHttpServer()).put(`/api/v1/documents/${id}/favorite`).send({ favorite: 'true' }).expect(400);
    await request(app.getHttpServer()).post('/api/v1/documents/invalid/visit').expect(400);
    expect(repository.update).not.toHaveBeenCalled();
    await request(app.getHttpServer()).put(`/api/v1/documents/${id}/favorite`).send({ favorite: true }).expect(204);
    expect(repository.update).toHaveBeenCalledWith(actor, id, { favorite: true });
    await request(app.getHttpServer()).post(`/api/v1/documents/${id}/visit`).expect(204);
    expect(repository.update).toHaveBeenCalledWith(actor, id, { visited: true });
  });
  it('serializes dates and maps unavailable pages to 404', async () => {
    const id = randomUUID();
    const item = { documentId: id, title: 'Favorite', updatedAt: new Date('2026-09-08T00:00:00Z') };
    repository.list.mockResolvedValue({ favorites: [item], recent: [item] });
    await request(app.getHttpServer())
      .get('/api/v1/navigation')
      .expect(200)
      .expect(({ body }) => {
        expect(body.favorites[0].updatedAt).toBe('2026-09-08T00:00:00.000Z');
      });
    repository.update.mockResolvedValue(false);
    await request(app.getHttpServer()).post(`/api/v1/documents/${id}/visit`).expect(404);
  });
});
