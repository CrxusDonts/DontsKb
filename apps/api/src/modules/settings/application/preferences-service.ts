import type { ActorContext } from '@dontskb/shared';
import {
  defaultPreferences,
  preferenceUpdateSchema,
  type Preferences,
  type PreferencesPatch,
} from '../domain/preferences';
export interface PreferencesStore {
  read(userId: string): Promise<{ preferences: Preferences; updatedAt: Date } | null>;
  patch(
    userId: string,
    patch: PreferencesPatch,
    initializeOnly: boolean,
  ): Promise<{ preferences: Preferences; updatedAt: Date }>;
}
export class InvalidPreferencesError extends Error {}
export class PreferencesService {
  constructor(private readonly store: PreferencesStore) {}
  async read(actor: ActorContext) {
    const row = await this.store.read(actor.userId);
    return {
      userId: actor.userId,
      ...(row?.preferences ?? defaultPreferences),
      updatedAt: row?.updatedAt.toISOString() ?? null,
    };
  }
  async update(actor: ActorContext, input: unknown) {
    const parsed = preferenceUpdateSchema.safeParse(input);
    if (!parsed.success) throw new InvalidPreferencesError('Invalid preferences');
    const { initializeOnly = false, ...values } = parsed.data;
    const patch: PreferencesPatch = {
      ...(values.theme === undefined ? {} : { theme: values.theme }),
      ...(values.readingFont === undefined ? {} : { readingFont: values.readingFont }),
      ...(values.readingWidth === undefined ? {} : { readingWidth: values.readingWidth }),
    };
    const row = await this.store.patch(actor.userId, patch, initializeOnly);
    return { userId: actor.userId, ...row.preferences, updatedAt: row.updatedAt.toISOString() };
  }
}
