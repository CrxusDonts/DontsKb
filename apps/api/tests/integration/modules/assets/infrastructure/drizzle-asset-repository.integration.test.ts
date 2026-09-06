import { randomUUID } from 'node:crypto';

import type { UserId, WorkspaceId } from '@dontskb/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDatabaseClient } from '../../../../../src/db/client';
import { assets, user, workspaceMembers, workspaces } from '../../../../../src/db/schema';
import type { Asset } from '../../../../../src/modules/assets/domain/asset';
import { DrizzleAssetRepository } from '../../../../../src/modules/assets/infrastructure/drizzle-asset-repository';

const configuredDatabaseUrl = process.env.DATABASE_URL;
const describeWithDatabase = configuredDatabaseUrl === undefined ? describe.skip : describe;

describeWithDatabase('DrizzleAssetRepository', () => {
  const client = createDatabaseClient(configuredDatabaseUrl ?? '');
  const repository = new DrizzleAssetRepository(client.db);
  const userId = randomUUID() as UserId;
  const workspaceId = randomUUID() as WorkspaceId;
  const otherWorkspaceId = randomUUID() as WorkspaceId;

  beforeAll(async () => {
    const now = new Date('2026-09-05T00:00:00.000Z');
    await client.db.insert(user).values({
      id: userId,
      name: 'Asset owner',
      email: `asset-${userId}@example.test`,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    });
    await client.db.insert(workspaces).values([
      { id: workspaceId, name: 'Asset workspace', createdAt: now, updatedAt: now },
      { id: otherWorkspaceId, name: 'Other workspace', createdAt: now, updatedAt: now },
    ]);
    await client.db.insert(workspaceMembers).values({ workspaceId, userId, createdAt: now });
  });

  afterAll(async () => {
    await client.db.delete(assets).where(eq(assets.workspaceId, workspaceId));
    await client.db.delete(user).where(eq(user.id, userId));
    await client.db.delete(workspaces).where(eq(workspaces.id, otherWorkspaceId));
    await client.db.delete(workspaces).where(eq(workspaces.id, workspaceId));
    await client.close();
  });

  it('persists immutable metadata and scopes lookup by workspace', async () => {
    const id = randomUUID();
    const asset = {
      id,
      workspaceId,
      uploadedBy: userId,
      filename: 'notes.pdf',
      mimeType: 'application/pdf',
      size: 42,
      sha256: 'a'.repeat(64),
      storageKey: `workspaces/${workspaceId}/assets/2026/09/05/${id}/original.pdf`,
      status: 'active',
      createdAt: new Date('2026-09-05T00:01:00.000Z'),
    } satisfies Asset;

    await repository.save(asset);

    await expect(repository.findById(workspaceId, asset.id)).resolves.toEqual(asset);
    await expect(repository.findById(otherWorkspaceId, asset.id)).resolves.toBeNull();
  });
});
