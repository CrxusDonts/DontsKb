import { eq, sql } from 'drizzle-orm';
import { afterAll, expect, it } from 'vitest';
import { createDatabaseClient } from '../../../../src/db/client';
import { userPreferences } from '../../../../src/db/schema';
import { PostgresPreferencesStore } from '../../../../src/modules/settings/infrastructure/postgres-preferences-store';
import { PreferencesService } from '../../../../src/modules/settings/application/preferences-service';
import { requireIntegrationDatabaseUrl } from '../../../support/integration-database';
import { seedWorkspaceOwner } from '../../../support/integration-seeds';
const client = createDatabaseClient(requireIntegrationDatabaseUrl());
const store = new PostgresPreferencesStore(client.db);
afterAll(() => client.close());
it('persists choices in PostgreSQL and reloads them in a new service without leaking to other users', async () => {
  const actor = await seedWorkspaceOwner(client.db);
  const other = await seedWorkspaceOwner(client.db);
  const service = new PreferencesService(store);
  await service.update(actor, { theme: 'dark', readingFont: 'serif', readingWidth: 'wide' });
  const restarted = new PreferencesService(new PostgresPreferencesStore(client.db));
  expect(await restarted.read(actor)).toMatchObject({ theme: 'dark', readingFont: 'serif', readingWidth: 'wide' });
  expect(await restarted.read(other)).toMatchObject({ theme: 'system', updatedAt: null });
  const [row] = await client.db.select().from(userPreferences).where(eq(userPreferences.userId, actor.userId));
  expect(row?.theme).toBe('dark');
});
it('atomically preserves independent field updates from concurrent devices', async () => {
  const actor = await seedWorkspaceOwner(client.db);
  const service = new PreferencesService(store);
  await Promise.all([
    service.update(actor, { theme: 'dark' }),
    service.update(actor, { readingWidth: 'wide' }),
    service.update(actor, { readingFont: 'serif' }),
  ]);
  expect(await service.read(actor)).toMatchObject({ theme: 'dark', readingWidth: 'wide', readingFont: 'serif' });
});
it('does not let a late legacy initialization overwrite another device', async () => {
  const actor = await seedWorkspaceOwner(client.db);
  const service = new PreferencesService(store);
  await service.update(actor, { theme: 'dark', readingWidth: 'wide' });
  expect(await service.update(actor, { theme: 'light', readingWidth: 'standard', initializeOnly: true })).toMatchObject(
    { theme: 'dark', readingWidth: 'wide' },
  );
});
it('enforces allowed preferences at the database boundary', async () => {
  const actor = await seedWorkspaceOwner(client.db);
  await expect(
    client.db.execute(sql`insert into user_preferences(user_id,theme) values (${actor.userId},'invalid')`),
  ).rejects.toThrow();
  expect(await store.read(actor.userId)).toBeNull();
});
