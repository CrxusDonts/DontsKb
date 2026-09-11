import type { ActorContext } from '@dontskb/shared';
import { Scope, type INestApplication } from '@nestjs/common';
import { REQUEST } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DeviceAuthorizationService } from '../../../../../../src/modules/identity/application/device-authorization-service';
import { ACTOR_CONTEXT } from '../../../../../../src/modules/knowledge/knowledge.tokens';
import {
  DeviceAuthorizationConsumed,
  DeviceAuthorizationDenied,
  DeviceAuthorizationExpired,
  DeviceAuthorizationNotDecidable,
  DeviceAuthorizationPending,
  DeviceAuthorizationSlowDown,
  DeviceCodeInvalid,
  DeviceUserCodeInvalid,
  DeviceUserCodeNotFound,
} from '../../../../../../src/modules/identity/domain/device-authorization';
import { RequestThrottle } from '../../../../../../src/modules/identity/infrastructure/request-throttle';
import { AuthMiddleware } from '../../../../../../src/modules/identity/interfaces/http/auth.middleware';
import { InvalidCredentials } from '../../../../../../src/modules/identity/domain/auth-session';
import { DeviceAuthController } from '../../../../../../src/modules/identity/interfaces/http/device.controller';
import { AuthProblemDetailsFilter } from '../../../../../../src/modules/identity/interfaces/http/auth-problem-details.filter';

const actor = {
  userId: '00000000-0000-4000-8000-000000000001',
  workspaceId: '00000000-0000-4000-8000-000000000002',
} as ActorContext;
const grant = {
  deviceCode: 'A'.repeat(43),
  userCode: 'ABCD-2345',
  verificationUri: 'https://kb.example.test/authorize-device',
  verificationUriComplete: 'https://kb.example.test/authorize-device?user_code=ABCD-2345',
  expiresIn: 600,
  interval: 5,
};
const pair = {
  tokenType: 'Bearer',
  accessToken: 'access',
  expiresIn: 900,
  refreshToken: 'refresh',
  refreshExpiresAt: '2026-10-11T00:00:00.000Z',
};

describe('device authorization HTTP boundary', () => {
  let app: INestApplication;
  const authorize = vi.fn();
  const poll = vi.fn();
  const inspect = vi.fn();
  const decide = vi.fn();
  const listDevices = vi.fn();
  const revokeDevice = vi.fn();
  beforeEach(async () => {
    vi.resetAllMocks();
    const service = {
      authorize,
      poll,
      inspect,
      decide,
      listDevices,
      revokeDevice,
    } as unknown as DeviceAuthorizationService;
    const module = await Test.createTestingModule({
      controllers: [DeviceAuthController],
      providers: [
        AuthProblemDetailsFilter,
        { provide: DeviceAuthorizationService, useValue: service },
        { provide: RequestThrottle, useFactory: () => new RequestThrottle() },
        {
          provide: ACTOR_CONTEXT,
          scope: Scope.REQUEST,
          inject: [REQUEST],
          useFactory: (req: { actorContext: ActorContext }) => req.actorContext,
        },
      ],
    }).compile();
    app = module.createNestApplication();
    const auth = {
      authenticateIdentity: async (token: string) => {
        if (token !== 'test-access') throw new InvalidCredentials();
        return { userId: actor.userId, sessionId: '00000000-0000-4000-8000-000000000005' };
      },
    };
    const database = {
      db: {
        select: () => ({
          from: () => ({ where: () => ({ limit: async () => [{ workspaceId: actor.workspaceId }] }) }),
        }),
      },
    };
    const middleware = new AuthMiddleware(auth as never, database as never);
    // Mirror the production middleware exclusions for the anonymous device endpoints.
    const anonymousPost = new Set(['/api/v1/auth/device/authorize', '/api/v1/auth/device/token']);
    app.use((req: { method: string; path: string }, res: { status?: unknown }, next: () => void) => {
      if (req.method === 'POST' && anonymousPost.has(req.path)) return next();
      middleware.use(req as never, res as never, next);
    });
    app.setGlobalPrefix('api/v1');
    await app.init();
  });
  afterEach(async () => app.close());

  it('exposes anonymous authorization with a bounded grant shape', async () => {
    authorize.mockResolvedValue(grant);
    await request(app.getHttpServer())
      .post('/api/v1/auth/device/authorize')
      .send({ displayName: 'My CLI' })
      .expect(200)
      .expect(({ body: result }) =>
        expect(result).toMatchObject({
          userCode: 'ABCD-2345',
          verificationUri: grant.verificationUri,
          expiresIn: 600,
          interval: 5,
        }),
      )
      .expect('cache-control', 'no-store');
    expect(authorize).toHaveBeenCalledWith('My CLI');
    await request(app.getHttpServer()).post('/api/v1/auth/device/authorize').send({ displayName: '' }).expect(400);
    await request(app.getHttpServer())
      .post('/api/v1/auth/device/authorize')
      .send({ displayName: 'x', extra: 1 })
      .expect(400);
  });

  it('throttles anonymous authorization per source', async () => {
    authorize.mockResolvedValue(grant);
    for (let index = 0; index < 10; index += 1) {
      await request(app.getHttpServer())
        .post('/api/v1/auth/device/authorize')
        .send({ displayName: 'My CLI' })
        .expect(200);
    }
    await request(app.getHttpServer())
      .post('/api/v1/auth/device/authorize')
      .send({ displayName: 'My CLI' })
      .expect(429)
      .expect(({ body: result }) => expect(result).toMatchObject({ code: 'REQUEST_THROTTLED', status: 429 }))
      .expect('retry-after', /^\d+$/);
    expect(authorize).toHaveBeenCalledTimes(10);
  });

  it('returns a token pair once approved and maps polling states to problem codes', async () => {
    poll.mockResolvedValueOnce(pair);
    await request(app.getHttpServer())
      .post('/api/v1/auth/device/token')
      .send({ deviceCode: 'A'.repeat(43) })
      .expect(200)
      .expect(({ body: result }) => expect(result).toMatchObject({ tokenType: 'Bearer', expiresIn: 900 }))
      .expect('cache-control', 'no-store');
    const cases: [unknown, number, string, Record<string, unknown>?][] = [
      [new DeviceAuthorizationPending(5_000), 400, 'AUTHORIZATION_PENDING', {}],
      [new DeviceAuthorizationSlowDown(10_000), 400, 'SLOW_DOWN', { interval: 10 }],
      [new DeviceAuthorizationDenied(), 400, 'ACCESS_DENIED'],
      [new DeviceAuthorizationExpired(), 400, 'EXPIRED_TOKEN'],
      [new DeviceAuthorizationConsumed(), 400, 'DEVICE_AUTHORIZATION_CONSUMED'],
      [new DeviceCodeInvalid(), 400, 'DEVICE_CODE_INVALID'],
    ];
    for (const [error, status, code, extra = {}] of cases) {
      poll.mockRejectedValueOnce(error);
      await request(app.getHttpServer())
        .post('/api/v1/auth/device/token')
        .send({ deviceCode: 'A'.repeat(43) })
        .expect(status)
        .expect(({ body: result }) => expect(result).toMatchObject({ code, status, ...extra }));
    }
    await request(app.getHttpServer()).post('/api/v1/auth/device/token').send({ deviceCode: 'too-short' }).expect(400);
  });

  it('requires authentication for inspection, decisions and device management', async () => {
    inspect.mockResolvedValue({
      displayName: 'My CLI',
      status: 'pending',
      createdAt: new Date(),
      expiresAt: new Date(),
    });
    await request(app.getHttpServer()).post('/api/v1/auth/device/inspect').send({ userCode: 'ABCD-2345' }).expect(401);
    await request(app.getHttpServer())
      .post('/api/v1/auth/device/decision')
      .send({ userCode: 'ABCD-2345', decision: 'allow' })
      .expect(401);
    await request(app.getHttpServer()).get('/api/v1/auth/devices').expect(401);
    await request(app.getHttpServer())
      .post('/api/v1/auth/devices/00000000-0000-4000-8000-000000000003/revoke')
      .expect(401);
    expect(inspect).not.toHaveBeenCalled();
    expect(decide).not.toHaveBeenCalled();
    expect(listDevices).not.toHaveBeenCalled();
    expect(revokeDevice).not.toHaveBeenCalled();
  });

  it('inspects and decides by user code for the signed-in owner', async () => {
    inspect.mockResolvedValue({
      displayName: 'My CLI',
      status: 'pending',
      createdAt: new Date('2026-09-11T00:00:00Z'),
      expiresAt: new Date('2026-09-11T00:10:00Z'),
    });
    await request(app.getHttpServer())
      .post('/api/v1/auth/device/inspect')
      .set('Authorization', 'Bearer test-access')
      .send({ userCode: 'abcd2345' })
      .expect(200)
      .expect(({ body: result }) =>
        expect(result).toMatchObject({
          displayName: 'My CLI',
          status: 'pending',
          createdAt: '2026-09-11T00:00:00.000Z',
        }),
      );
    decide.mockResolvedValue({ status: 'approved' });
    await request(app.getHttpServer())
      .post('/api/v1/auth/device/decision')
      .set('Authorization', 'Bearer test-access')
      .send({ userCode: 'ABCD-2345', decision: 'allow' })
      .expect(200)
      .expect(({ body: result }) => expect(result).toEqual({ status: 'approved' }));
    decide.mockRejectedValue(new DeviceAuthorizationNotDecidable('already_decided'));
    await request(app.getHttpServer())
      .post('/api/v1/auth/device/decision')
      .set('Authorization', 'Bearer test-access')
      .send({ userCode: 'ABCD-2345', decision: 'deny' })
      .expect(409)
      .expect(({ body: result }) => expect(result.code).toBe('DEVICE_AUTHORIZATION_ALREADY_DECIDED'));
    decide.mockRejectedValue(new DeviceUserCodeNotFound());
    await request(app.getHttpServer())
      .post('/api/v1/auth/device/decision')
      .set('Authorization', 'Bearer test-access')
      .send({ userCode: '4444-4444', decision: 'deny' })
      .expect(404);
    inspect.mockRejectedValue(new DeviceUserCodeInvalid());
    await request(app.getHttpServer())
      .post('/api/v1/auth/device/inspect')
      .set('Authorization', 'Bearer test-access')
      .send({ userCode: '!!!!!!!!' })
      .expect(400)
      .expect(({ body: result }) => expect(result.code).toBe('DEVICE_USER_CODE_INVALID'));
  });

  it('lists and revokes CLI sessions', async () => {
    listDevices.mockResolvedValue([
      {
        id: '00000000-0000-4000-8000-000000000003',
        clientKind: 'cli',
        clientName: 'My CLI',
        createdAt: new Date('2026-09-11T00:00:00Z'),
        expiresAt: new Date('2026-10-11T00:00:00Z'),
        revokedAt: null,
      },
    ]);
    await request(app.getHttpServer())
      .get('/api/v1/auth/devices')
      .set('Authorization', 'Bearer test-access')
      .expect(200)
      .expect(({ body: result }) =>
        expect(result.items).toMatchObject([
          { id: '00000000-0000-4000-8000-000000000003', clientName: 'My CLI', revokedAt: null },
        ]),
      );
    await request(app.getHttpServer())
      .post('/api/v1/auth/devices/00000000-0000-4000-8000-000000000003/revoke')
      .set('Authorization', 'Bearer test-access')
      .expect(204);
    revokeDevice.mockRejectedValue(new DeviceUserCodeNotFound());
    await request(app.getHttpServer())
      .post('/api/v1/auth/devices/00000000-0000-4000-8000-000000000009/revoke')
      .set('Authorization', 'Bearer test-access')
      .expect(404);
  });
});
