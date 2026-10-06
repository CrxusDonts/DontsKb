import { eq } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import { userPreferences } from '../../../db/schema';
import type { PreferencesStore } from '../application/preferences-service';
import { defaultPreferences, type PreferencesPatch } from '../domain/preferences';
export class PostgresPreferencesStore implements PreferencesStore {
  constructor(private readonly db: DatabaseClient) {}
  async read(userId: string) {
    const [row] = await this.db.select().from(userPreferences).where(eq(userPreferences.userId, userId)).limit(1);
    return row
      ? {
          preferences: { theme: row.theme, readingFont: row.readingFont, readingWidth: row.readingWidth },
          updatedAt: row.updatedAt,
        }
      : null;
  }
  async patch(userId: string, patch: PreferencesPatch, initializeOnly: boolean) {
    const insert = this.db
      .insert(userPreferences)
      .values({ userId, ...defaultPreferences, ...patch, updatedAt: new Date() });
    // SQL merges only supplied columns; simultaneous devices changing different preferences do not overwrite each other.
    const [row] = await (initializeOnly
      ? insert.onConflictDoNothing()
      : insert.onConflictDoUpdate({ target: userPreferences.userId, set: { ...patch, updatedAt: new Date() } })
    ).returning();
    if (row)
      return {
        preferences: { theme: row.theme, readingFont: row.readingFont, readingWidth: row.readingWidth },
        updatedAt: row.updatedAt,
      };
    const current = await this.read(userId);
    if (!current) throw new Error('Account preferences unavailable');
    return current;
  }
}
