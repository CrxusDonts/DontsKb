import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppModule } from '../../../../../../src/app.module';
import { createDatabaseClient } from '../../../../../../src/db/client';
import { documents, user, workspaceMembers, workspaces } from '../../../../../../src/db/schema';
import { configureHttpApplication } from '../../../../../../src/main';
import { createAuth } from '../../../../../../src/modules/identity/infrastructure/auth';
import { DatabaseConnection } from '../../../../../../src/db/database-connection';
import { listenTestHttpApp } from '../../../../../support/http-testing';

const configuredDatabaseUrl = process.env.TEST_DATABASE_URL;
const databaseUrl = configuredDatabaseUrl ?? '';
const execFileAsync = promisify(execFile);
const repositoryRoot = fileURLToPath(new URL('../../../../../../../../', import.meta.url));
const describeWithDatabase = configuredDatabaseUrl === undefined ? describe.skip : describe;

describeWithDatabase('authentication boundary', () => {
  let app: INestApplication;
  let testDatabase: ReturnType<typeof createDatabaseClient>;
  const cleanupUserIds: string[] = [];
  const cleanupWorkspaceIds: string[] = [];

  beforeEach(async () => {
    vi.stubEnv('JWT_SECRET', 'http-auth-test-jwt-secret-at-least-32-bytes');
    vi.stubEnv('APP_ORIGIN', 'http://localhost:3000');
    vi.stubEnv('SETTINGS_ENCRYPTION_KEY', '');
    testDatabase = createDatabaseClient(databaseUrl);
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication({ bodyParser: false });
    configureHttpApplication(app);
    await listenTestHttpApp(app);
  });

  afterEach(async () => {
    await app?.close();
    const workspaceIds = cleanupWorkspaceIds.splice(0);
    for (const workspaceId of workspaceIds) {
      await testDatabase.db.delete(documents).where(eq(documents.workspaceId, workspaceId));
    }
    for (const userId of cleanupUserIds.splice(0)) {
      await testDatabase.db.delete(user).where(eq(user.id, userId));
    }
    for (const workspaceId of workspaceIds) {
      await testDatabase.db.delete(workspaces).where(eq(workspaces.id, workspaceId));
    }
    await testDatabase?.close();
    vi.unstubAllEnvs();
  });

  async function createBootstrapIdentity() {
    const email = `auth-e2e-${randomUUID()}@example.test`;
    const password = `Test-${randomUUID()}`;
    const workspaceId = randomUUID();
    const bootstrapAuth = createAuth(testDatabase.db, { allowSignUp: true });
    const signedUp = await bootstrapAuth.api.signUpEmail({
      body: { name: 'E2E owner', email, password },
    });
    const now = new Date();

    cleanupUserIds.push(signedUp.user.id);
    cleanupWorkspaceIds.push(workspaceId);
    await testDatabase.db.transaction(async transaction => {
      await transaction.insert(workspaces).values({
        id: workspaceId,
        name: 'Personal',
        createdAt: now,
        updatedAt: now,
      });
      await transaction.insert(workspaceMembers).values({
        workspaceId,
        userId: signedUp.user.id,
        createdAt: now,
      });
    });

    return { email, password, workspaceId };
  }

  async function signIn(identity: { email: string; password: string }): Promise<string> {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: identity.email, password: identity.password })
      .expect(200);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(response.headers['cache-control']).toContain('no-store');
    return `Bearer ${response.body.accessToken}`;
  }

  async function runBootstrap(email: string, password: string) {
    return execFileAsync(
      'corepack',
      ['pnpm', '--filter', '@dontskb/api', 'user:bootstrap', '--email', email, '--password-env', 'E2E_PASSWORD'],
      {
        cwd: repositoryRoot,
        env: {
          ...process.env,
          DATABASE_URL: databaseUrl,
          E2E_PASSWORD: password,
        },
      },
    );
  }

  it('rejects document access without a session', async () => {
    await request(app.getHttpServer()).get(`/api/v1/documents/${randomUUID()}`).expect(401);
  });

  it('protects account preferences and persists them across login without requiring service encryption', async () => {
    const path = '/api/v1/settings/preferences';
    await request(app.getHttpServer()).get(path).expect(401);
    await request(app.getHttpServer()).patch(path).send({ theme: 'dark' }).expect(401);
    const identity = await createBootstrapIdentity();
    const authorization = await signIn(identity);
    const changed = await request(app.getHttpServer())
      .patch(path)
      .set('Authorization', authorization)
      .send({ theme: 'dark', readingFont: 'serif', readingWidth: 'wide' })
      .expect(200);
    expect(changed.body).toMatchObject({ theme: 'dark', readingFont: 'serif', readingWidth: 'wide' });
    const newLogin = await signIn(identity);
    const restored = await request(app.getHttpServer()).get(path).set('Authorization', newLogin).expect(200);
    expect(restored.body).toEqual(changed.body);
    const other = await createBootstrapIdentity();
    const otherAuthorization = await signIn(other);
    const defaults = await request(app.getHttpServer()).get(path).set('Authorization', otherAuthorization).expect(200);
    expect(defaults.body).toMatchObject({
      theme: 'system',
      readingFont: 'sans',
      readingWidth: 'standard',
      updatedAt: null,
    });
    await request(app.getHttpServer())
      .patch(path)
      .set('Authorization', otherAuthorization)
      .send({ userId: changed.body.userId, theme: 'light' })
      .expect(400);
    expect((await request(app.getHttpServer()).get(path).set('Authorization', newLogin).expect(200)).body.theme).toBe(
      'dark',
    );
  });

  it('protects every asset grant endpoint and rejects revoked access before signing', async () => {
    await request(app.getHttpServer()).get('/api/v1/assets/config').expect(401);
    await request(app.getHttpServer())
      .post('/api/v1/assets/uploads')
      .send({ filename: 'file.txt', mimeType: 'text/plain', size: 5 })
      .expect(401);
    await request(app.getHttpServer()).post(`/api/v1/assets/uploads/${randomUUID()}/complete`).expect(401);
    await request(app.getHttpServer()).post('/api/v1/assets/access').send({ assetIds: [] }).expect(401);
    const identity = await createBootstrapIdentity();
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: identity.email, password: identity.password })
      .expect(200);
    const authorization = `Bearer ${login.body.accessToken}`;
    await request(app.getHttpServer()).get('/api/v1/assets/config').set('Authorization', authorization).expect(200);
    await request(app.getHttpServer())
      .post('/api/v1/assets/access')
      .set('Authorization', authorization)
      .send({ assetIds: [] })
      .expect(200)
      .expect('cache-control', 'no-store');
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${login.body.refreshToken}`)
      .expect(204);
    await request(app.getHttpServer())
      .post('/api/v1/assets/access')
      .set('Authorization', authorization)
      .send({ assetIds: [] })
      .expect(401);
    await request(app.getHttpServer())
      .post('/api/v1/assets/uploads')
      .set('Authorization', authorization)
      .send({ filename: 'file.txt', mimeType: 'text/plain', size: 5 })
      .expect(401);
  });

  it('maps a JWT to its server-owned workspace ActorContext', async () => {
    const identity = await createBootstrapIdentity();
    const cookies = await signIn(identity);

    const created = await request(app.getHttpServer())
      .post('/api/v1/documents')
      .set('Authorization', cookies)
      .set('X-Workspace-Id', randomUUID())
      .send({ title: 'Private page' })
      .expect(201);

    expect(created.body.workspaceId).toBe(identity.workspaceId);
  });

  it('does not leak ActorContext between authenticated requests', async () => {
    const firstIdentity = await createBootstrapIdentity();
    const secondIdentity = await createBootstrapIdentity();
    const firstCookies = await signIn(firstIdentity);
    const secondCookies = await signIn(secondIdentity);

    const firstDocument = await request(app.getHttpServer())
      .post('/api/v1/documents')
      .set('Authorization', firstCookies)
      .send({ title: 'First private page' })
      .expect(201);
    const secondDocument = await request(app.getHttpServer())
      .post('/api/v1/documents')
      .set('Authorization', secondCookies)
      .send({ title: 'Second private page' })
      .expect(201);

    expect(firstDocument.body.workspaceId).toBe(firstIdentity.workspaceId);
    expect(secondDocument.body.workspaceId).toBe(secondIdentity.workspaceId);
    expect(secondDocument.body.workspaceId).not.toBe(firstDocument.body.workspaceId);
  });

  it('keeps public account registration disabled', async () => {
    const email = `auth-e2e-${randomUUID()}@example.test`;

    const response = await request(app.getHttpServer())
      .post('/api/auth/sign-up/email')
      .send({ name: 'Not invited', email, password: `Test-${randomUUID()}` })
      .expect(404);
    expect(response.headers['set-cookie']).toBeUndefined();

    const matchingUsers = await testDatabase.db.select({ id: user.id }).from(user).where(eq(user.email, email));
    expect(matchingUsers).toHaveLength(0);
  });

  it('rotates without cookies and immediately rejects JWT after logout with the consumed credential', async () => {
    const identity = await createBootstrapIdentity();
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: identity.email, password: identity.password })
      .expect(200);
    expect(login.headers['set-cookie']).toBeUndefined();
    expect(login.headers['cache-control']).toBe('no-store');
    expect(login.body).toMatchObject({ tokenType: 'Bearer', expiresIn: 900 });
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${login.body.accessToken}`)
      .expect(200)
      .expect(({ body }) =>
        expect(body).toMatchObject({ workspaceId: identity.workspaceId, userId: expect.any(String) }),
      );
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${login.body.refreshToken}`)
      .expect(401);
    const refreshed = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Authorization', `Bearer ${login.body.refreshToken}`)
      .expect(200);
    expect(refreshed.body.refreshToken).not.toBe(login.body.refreshToken);
    expect(refreshed.body.refreshExpiresAt).toBe(login.body.refreshExpiresAt);
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${login.body.refreshToken}`)
      .expect(204);
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${login.body.refreshToken}`)
      .expect(204);
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${'a'.repeat(43)}`)
      .expect(204);
    await request(app.getHttpServer()).post('/api/v1/auth/logout').set('Authorization', 'Bearer malformed').expect(401);
    await request(app.getHttpServer()).post('/api/v1/auth/logout').expect(401);
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${refreshed.body.accessToken}`)
      .expect(401);
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Authorization', `Bearer ${refreshed.body.refreshToken}`)
      .expect(401);
  });

  it('rejects a real legacy session Cookie and exposes no public Better Auth login', async () => {
    const identity = await createBootstrapIdentity();
    const old = await createAuth(testDatabase.db).api.signInEmail({ body: identity, asResponse: true });
    const cookie = old.headers.get('set-cookie');
    expect(cookie).toBeTruthy();
    await request(app.getHttpServer()).get('/api/v1/auth/me').set('Cookie', cookie!).expect(401);
    await request(app.getHttpServer()).post('/api/auth/sign-in/email').send(identity).expect(404);
  });

  it('sanitizes bad inputs and invalid credentials, and ignores forged forwarded sources for throttling', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'bad', password: 'secret' })
      .expect(400)
      .expect('content-type', /application\/problem\+json/);
    await request(app.getHttpServer()).post('/api/v1/auth/refresh').expect(401);
    const identity = await createBootstrapIdentity();
    const wrong = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: identity.email, password: 'wrong' })
      .expect(401);
    const unknown = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'unknown@example.test', password: 'wrong' })
      .expect(401);
    expect(wrong.body).toEqual(unknown.body);
    expect(JSON.stringify(wrong.body)).not.toMatch(/password|wrong|unknown@example/);
    for (let n = 0; n < 4; n++)
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', `10.0.0.${n}`)
        .send({ email: identity.email.toUpperCase(), password: 'wrong' })
        .expect(401);
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '8.8.8.8')
      .send({ email: identity.email, password: identity.password })
      .expect(429)
      .expect('cache-control', 'no-store');
    await request(app.getHttpServer()).get('/health/live').expect(200);
  });

  it('enforces the connection limit across different accounts and forged proxy headers', async () => {
    for (let n = 0; n < 30; n++)
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', `10.0.0.${n}`)
        .send({ email: `missing-${n}@example.test`, password: 'invalid' })
        .expect(401);
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '8.8.8.8')
      .send({ email: 'another@example.test', password: 'invalid' })
      .expect(429);
  });

  it('reports database failures as sanitized 500 errors on login and access authentication', async () => {
    const identity = await createBootstrapIdentity();
    const authorization = await signIn(identity);
    const spy = vi.spyOn(app.get(DatabaseConnection).db, 'select').mockImplementation(() => {
      throw new Error('postgres://private:secret@database/secret');
    });
    try {
      for (const operation of [
        () =>
          request(app.getHttpServer())
            .post('/api/v1/auth/login')
            .send({ email: identity.email, password: identity.password }),
        () => request(app.getHttpServer()).get('/api/v1/auth/me').set('Authorization', authorization),
      ]) {
        const response = await operation()
          .expect(500)
          .expect('content-type', /application\/problem\+json/)
          .expect('cache-control', 'no-store');
        expect(response.body.code).toBe('INTERNAL_SERVER_ERROR');
        expect(JSON.stringify(response.body)).not.toMatch(/postgres|private|secret/);
      }
    } finally {
      spy.mockRestore();
    }
  });

  it('rejects a plaintext password command-line argument', async () => {
    const email = `auth-e2e-${randomUUID()}@example.test`;

    await expect(
      execFileAsync(
        'corepack',
        ['pnpm', '--filter', '@dontskb/api', 'user:bootstrap', '--email', email, '--password', 'visible-secret'],
        {
          cwd: repositoryRoot,
          env: { ...process.env, DATABASE_URL: databaseUrl },
        },
      ),
    ).rejects.toMatchObject({
      stderr: expect.stringContaining('--password is not supported'),
    });

    const matchingUsers = await testDatabase.db.select({ id: user.id }).from(user).where(eq(user.email, email));
    expect(matchingUsers).toHaveLength(0);
  });

  it('limits the password environment escape hatch to automated test runs', async () => {
    const email = `auth-e2e-${randomUUID()}@example.test`;

    await expect(
      execFileAsync(
        'corepack',
        ['pnpm', '--filter', '@dontskb/api', 'user:bootstrap', '--email', email, '--password-env', 'E2E_PASSWORD'],
        {
          cwd: repositoryRoot,
          env: {
            ...process.env,
            DATABASE_URL: databaseUrl,
            E2E_PASSWORD: `Test-${randomUUID()}`,
            NODE_ENV: 'production',
          },
        },
      ),
    ).rejects.toMatchObject({
      stderr: expect.stringContaining('--password-env is only available with NODE_ENV=test'),
    });

    const matchingUsers = await testDatabase.db.select({ id: user.id }).from(user).where(eq(user.email, email));
    expect(matchingUsers).toHaveLength(0);
  });

  it('bootstraps exactly one personal workspace from E2E_PASSWORD and is idempotent', async () => {
    const email = `auth-e2e-${randomUUID()}@example.test`;
    const password = `Test-${randomUUID()}`;

    await runBootstrap(email, password);
    await runBootstrap(email, password);

    const matchingUsers = await testDatabase.db.select({ id: user.id }).from(user).where(eq(user.email, email));
    expect(matchingUsers).toHaveLength(1);
    const userId = matchingUsers[0]?.id;
    if (userId === undefined) {
      throw new Error('Expected the bootstrap user to exist.');
    }
    cleanupUserIds.push(userId);

    const memberships = await testDatabase.db
      .select({ workspaceId: workspaceMembers.workspaceId })
      .from(workspaceMembers)
      .where(eq(workspaceMembers.userId, userId));
    expect(memberships).toHaveLength(1);
    const workspaceId = memberships[0]?.workspaceId;
    if (workspaceId === undefined) {
      throw new Error('Expected the bootstrap workspace to exist.');
    }
    cleanupWorkspaceIds.push(workspaceId);
    expect(await signIn({ email, password })).toMatch(/^Bearer /);
  });
});
