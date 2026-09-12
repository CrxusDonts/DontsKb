import { randomUUID } from 'node:crypto';

import type { ActorContext, UserId, WorkspaceId } from '@dontskb/shared';
import type { DatabaseClient } from '../../src/db/client';
import { user, workspaceMembers, workspaces } from '../../src/db/schema';

type SeedWorkspaceOwnerOptions = {
  userId?: string;
  workspaceId?: string;
  userName?: string;
  workspaceName?: string;
  now?: Date;
  emailVerified?: boolean;
  member?: boolean;
};

export async function seedWorkspaceOwner(
  db: DatabaseClient,
  {
    userId = randomUUID(),
    workspaceId = randomUUID(),
    userName = 'Integration owner',
    workspaceName = 'Integration test',
    now = new Date(),
    emailVerified = false,
    member = false,
  }: SeedWorkspaceOwnerOptions = {},
): Promise<ActorContext> {
  await db.insert(user).values({
    id: userId,
    name: userName,
    email: `${userId}@example.test`,
    emailVerified,
    createdAt: now,
    updatedAt: now,
  });
  await db.insert(workspaces).values({ id: workspaceId, name: workspaceName, createdAt: now, updatedAt: now });
  if (member) await db.insert(workspaceMembers).values({ workspaceId, userId, createdAt: now });
  return { userId: userId as UserId, workspaceId: workspaceId as WorkspaceId };
}
