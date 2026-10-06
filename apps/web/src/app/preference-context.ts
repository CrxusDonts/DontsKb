import { createContext, useContext } from 'react';
import type { PreferencePatch, PreferencesSnapshot } from './account-preferences';
export const AccountPreferencesContext = createContext<
  (PreferencesSnapshot & { update: (patch: PreferencePatch) => void; retry: () => void }) | null
>(null);
export const useAccountPreferences = () => useContext(AccountPreferencesContext);
