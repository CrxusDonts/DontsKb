import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AppModule } from '../../../../../../src/app.module';
import { createDatabaseClient } from '../../../../../../src/db/client';
import { documents, user, workspaceMembers, workspaces } from '../../../../../../src/db/schema';
import { configureHttpApplication } from '../../../../../../src/main';
import { createAuth } from '../../../../../../src/modules/identity/infrastructure/auth';

const configuredDatabaseUrl = process.env.DATABASE_URL;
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
    testDatabase = createDatabaseClient(databaseUrl);
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication({ bodyParser: false });
    configureHttpApplication(app);
    await app.init();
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
    await testDatabase.db.transaction(async (transaction) => {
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

  async function signIn(identity: { email: string; password: string }): Promise<string[]> {
    const response = await request(app.getHttpServer())
      .post('/api/auth/sign-in/email')
      .send({ email: identity.email, password: identity.password })
      .expect(200);
    const setCookie = response.headers['set-cookie'];
    expect(setCookie).toBeDefined();
    if (setCookie === undefined) {
      throw new Error('Expected Better Auth to set a session cookie.');
    }

    return Array.isArray(setCookie) ? setCookie : [setCookie];
  }

  async function runBootstrap(email: string, password: string) {
    return execFileAsync('corepack', [
      'pnpm',
      '--filter',
      '@dontskb/api',
      'user:bootstrap',
      '--email',
      email,
      '--password-env',
      'E2E_PASSWORD',
    ], {
      cwd: repositoryRoot,
      env: {
        ...process.env,
        DATABASE_URL: databaseUrl,
        E2E_PASSWORD: password,
      },
    });
  }

  it('rejects document access without a session', async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/documents/${randomUUID()}`)
      .expect(401);
  });

  it('maps an authenticated cookie session to its server-owned workspace ActorContext', async () => {
    const identity = await createBootstrapIdentity();
    const cookies = await signIn(identity);

    const created = await request(app.getHttpServer())
      .post('/api/v1/documents')
      .set('Cookie', cookies)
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
      .set('Cookie', firstCookies)
      .send({ title: 'First private page' })
      .expect(201);
    const secondDocument = await request(app.getHttpServer())
      .post('/api/v1/documents')
      .set('Cookie', secondCookies)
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
      .expect(400);
    expect(response.body.code).toBe('EMAIL_PASSWORD_SIGN_UP_DISABLED');

    const matchingUsers = await testDatabase.db.select({ id: user.id }).from(user).where(eq(user.email, email));
    expect(matchingUsers).toHaveLength(0);
  });

  it('rejects a plaintext password command-line argument', async () => {
    const email = `auth-e2e-${randomUUID()}@example.test`;

    await expect(execFileAsync('corepack', [
      'pnpm',
      '--filter',
      '@dontskb/api',
      'user:bootstrap',
      '--email',
      email,
      '--password',
      'visible-secret',
    ], {
      cwd: repositoryRoot,
      env: { ...process.env, DATABASE_URL: databaseUrl },
    })).rejects.toMatchObject({
      stderr: expect.stringContaining('--password is not supported'),
    });

    const matchingUsers = await testDatabase.db.select({ id: user.id }).from(user).where(eq(user.email, email));
    expect(matchingUsers).toHaveLength(0);
  });

  it('limits the password environment escape hatch to automated test runs', async () => {
    const email = `auth-e2e-${randomUUID()}@example.test`;

    await expect(execFileAsync('corepack', [
      'pnpm',
      '--filter',
      '@dontskb/api',
      'user:bootstrap',
      '--email',
      email,
      '--password-env',
      'E2E_PASSWORD',
    ], {
      cwd: repositoryRoot,
      env: {
        ...process.env,
        DATABASE_URL: databaseUrl,
        E2E_PASSWORD: `Test-${randomUUID()}`,
        NODE_ENV: 'production',
      },
    })).rejects.toMatchObject({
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
  });
});
