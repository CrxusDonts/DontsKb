import type { ActorContext } from '@dontskb/shared';
import { expect, it } from 'vitest';
import {
  PreferencesService,
  type PreferencesStore,
} from '../../../../src/modules/settings/application/preferences-service';
import {
  defaultPreferences,
  type Preferences,
  type PreferencesPatch,
} from '../../../../src/modules/settings/domain/preferences';
class MemoryStore implements PreferencesStore {
  rows = new Map<string, { preferences: Preferences; updatedAt: Date }>();
  async read(id: string) {
    return this.rows.get(id) ?? null;
  }
  async patch(id: string, patch: PreferencesPatch, initializeOnly: boolean) {
    const previous = this.rows.get(id);
    if (previous && initializeOnly) return previous;
    const row = {
      preferences: { ...(previous?.preferences ?? defaultPreferences), ...patch },
      updatedAt: new Date('2026-10-06T00:00:00Z'),
    };
    this.rows.set(id, row);
    return row;
  }
}
const actor = { userId: 'user-a', workspaceId: 'workspace-a' } as ActorContext;
it('persists account preferences independently from workspace and other accounts', async () => {
  const store = new MemoryStore();
  const service = new PreferencesService(store);
  expect(await service.read(actor)).toMatchObject({
    theme: 'system',
    readingFont: 'sans',
    readingWidth: 'standard',
    updatedAt: null,
  });
  await service.update(actor, { theme: 'dark' });
  await service.update(actor, { readingFont: 'serif' });
  expect(
    await new PreferencesService(store).read({ ...actor, workspaceId: 'another-workspace' } as ActorContext),
  ).toMatchObject({ theme: 'dark', readingFont: 'serif' });
  expect(await service.read({ ...actor, userId: 'other-user' } as ActorContext)).toMatchObject({
    theme: 'system',
    readingFont: 'sans',
    updatedAt: null,
  });
});
it('initializes legacy preferences once without replacing saved database values', async () => {
  const service = new PreferencesService(new MemoryStore());
  await service.update(actor, { theme: 'dark', readingWidth: 'wide', initializeOnly: true });
  expect(await service.update(actor, { theme: 'light', readingWidth: 'standard', initializeOnly: true })).toMatchObject(
    { theme: 'dark', readingWidth: 'wide' },
  );
});
it.each([{ theme: 'sepia' }, { readingFont: 'unknown' }, { userId: 'other-user', theme: 'dark' }, {}])(
  'rejects invalid preference updates %j',
  async input => {
    const service = new PreferencesService(new MemoryStore());
    await expect(service.update(actor, input)).rejects.toThrow('Invalid preferences');
    expect(await service.read(actor)).toMatchObject({ updatedAt: null });
  },
);
