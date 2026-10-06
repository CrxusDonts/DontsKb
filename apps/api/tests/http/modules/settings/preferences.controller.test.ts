import type { ActorContext } from '@dontskb/shared';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, expect, it } from 'vitest';
import { PreferencesController } from '../../../../src/modules/settings/interfaces/http/preferences.controller';
import {
  PreferencesService,
  type PreferencesStore,
} from '../../../../src/modules/settings/application/preferences-service';
import {
  defaultPreferences,
  type Preferences,
  type PreferencesPatch,
} from '../../../../src/modules/settings/domain/preferences';
import { ACTOR_CONTEXT } from '../../../../src/modules/identity/identity.tokens';
import { listenTestHttpApp } from '../../../support/http-testing';
let app: INestApplication | undefined;
afterEach(async () => {
  await app?.close();
});
it('serves authenticated account preferences, merges fields and rejects client-supplied ownership', async () => {
  const rows = new Map<string, { preferences: Preferences; updatedAt: Date }>();
  const store: PreferencesStore = {
    read: async id => rows.get(id) ?? null,
    patch: async (id, patch: PreferencesPatch) => {
      const row = {
        preferences: { ...(rows.get(id)?.preferences ?? defaultPreferences), ...patch },
        updatedAt: new Date(),
      };
      rows.set(id, row);
      return row;
    },
  };
  const module = await Test.createTestingModule({
    controllers: [PreferencesController],
    providers: [
      { provide: ACTOR_CONTEXT, useValue: { userId: 'account-a', workspaceId: 'workspace-a' } as ActorContext },
      { provide: PreferencesService, useValue: new PreferencesService(store) },
    ],
  }).compile();
  app = module.createNestApplication();
  app.setGlobalPrefix('api/v1');
  await listenTestHttpApp(app);
  const initial = await request(app.getHttpServer()).get('/api/v1/settings/preferences').expect(200);
  expect(initial.headers['cache-control']).toBe('no-store');
  expect(initial.body).toMatchObject({ userId: 'account-a', theme: 'system', updatedAt: null });
  await request(app.getHttpServer()).patch('/api/v1/settings/preferences').send({ theme: 'dark' }).expect(200);
  const changed = await request(app.getHttpServer())
    .patch('/api/v1/settings/preferences')
    .send({ readingWidth: 'wide' })
    .expect(200);
  expect(changed.body).toMatchObject({ theme: 'dark', readingWidth: 'wide' });
  await request(app.getHttpServer())
    .patch('/api/v1/settings/preferences')
    .send({ userId: 'account-b', theme: 'light' })
    .expect(400);
  await request(app.getHttpServer()).patch('/api/v1/settings/preferences').send({ initializeOnly: true }).expect(400);
  expect((await request(app.getHttpServer()).get('/api/v1/settings/preferences')).body.theme).toBe('dark');
});
