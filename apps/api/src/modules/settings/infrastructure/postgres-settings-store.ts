import { eq } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import { workspaceSettings } from '../../../db/schema';
import type { SettingsStore } from '../application/settings-service';
export class PostgresSettingsStore implements SettingsStore {
  constructor(private readonly db: DatabaseClient) {}
  async read(workspaceId: string) {
    return (
      (
        await this.db.select().from(workspaceSettings).where(eq(workspaceSettings.workspaceId, workspaceId)).limit(1)
      )[0] ?? null
    );
  }
  async write(workspaceId: string, value: unknown) {
    const updatedAt = new Date();
    await this.db
      .insert(workspaceSettings)
      .values({ workspaceId, value, updatedAt })
      .onConflictDoUpdate({ target: workspaceSettings.workspaceId, set: { value, updatedAt } });
    return updatedAt;
  }
}
