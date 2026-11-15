import { listModelIntents } from './model-intent-storage';
import type { ModelProfile, ModelProfileMutation } from './model-profiles-api';
export type ProfileSaveIntent = {
  profile: ModelProfile | null;
  body: Omit<ModelProfileMutation, 'apiKey'>;
  requiresKey: boolean;
};
export const profileIntentKey = (scope: string) => `dontskb:model-profile-save:v1:${scope}`;
export function readProfileIntents(scope: string): ProfileSaveIntent[] {
  return listModelIntents(profileIntentKey(scope)).filter((entry): entry is ProfileSaveIntent => {
    try {
      const value = entry as ProfileSaveIntent | null;
      if (
        !value ||
        typeof value !== 'object' ||
        typeof value.requiresKey !== 'boolean' ||
        !value.body ||
        'apiKey' in value.body ||
        !/^[0-9a-f-]{36}$/i.test(value.body.operationId) ||
        typeof value.body.name !== 'string' ||
        typeof value.body.baseUrl !== 'string' ||
        typeof value.body.modelName !== 'string' ||
        !(value.profile === null || typeof value.profile?.id === 'string')
      )
        return false;
      return true;
    } catch {
      return false;
    }
  });
}
export function readProfileIntent(scope: string): ProfileSaveIntent | null {
  return readProfileIntents(scope)[0] ?? null;
}
