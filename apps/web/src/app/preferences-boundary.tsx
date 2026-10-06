import { type ReactNode, useEffect, useState, useSyncExternalStore } from 'react';
import type { AuthSession } from '../features/auth/auth-session';
import {
  readReadingFontPreference,
  readReadingWidthPreference,
  setReadingFontPreference,
  setReadingWidthPreference,
} from '../features/workspace/reading-preference';
import { AccountPreferencesStore, type PreferenceResponse } from './account-preferences';
import { AccountPreferencesContext } from './preference-context';
import { useApiClient } from './providers';
import { applyTheme, readThemePreference, setThemePreference } from './theme';
function validate(response: unknown): PreferenceResponse {
  const value = response as Partial<PreferenceResponse> | null;
  if (
    !value ||
    typeof value.userId !== 'string' ||
    !['system', 'light', 'dark'].includes(value.theme ?? '') ||
    !['sans', 'serif'].includes(value.readingFont ?? '') ||
    !['standard', 'wide'].includes(value.readingWidth ?? '') ||
    (value.updatedAt !== null && typeof value.updatedAt !== 'string')
  )
    throw new Error('Invalid account preferences');
  return value as PreferenceResponse;
}
export function PreferencesBoundary({
  session,
  children,
}: {
  session: Pick<AuthSession, 'hasSession'> & Partial<Pick<AuthSession, 'subscribe'>>;
  children: ReactNode;
}) {
  const api = useApiClient();
  const [store] = useState(
    () =>
      new AccountPreferencesStore(
        {
          read: async () => {
            const { data, error } = await api.GET('/api/v1/settings/preferences');
            if (error || !data) throw new Error('Unable to read preferences');
            return validate(data);
          },
          update: async patch => {
            const { data, error } = await api.PATCH('/api/v1/settings/preferences', { body: patch });
            if (error || !data) throw new Error('Unable to save preferences');
            return validate(data);
          },
        },
        {
          getItem: key => localStorage.getItem(key),
          setItem: (key, value) => localStorage.setItem(key, value),
          removeItem: key => localStorage.removeItem(key),
        },
        {
          theme: readThemePreference(),
          readingFont: readReadingFontPreference(),
          readingWidth: readReadingWidthPreference(),
        },
        value => {
          setThemePreference(value.theme);
          setReadingWidthPreference(value.readingWidth);
          setReadingFontPreference(value.readingFont);
        },
      ),
  );
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  useEffect(() => {
    let disposed = false;
    let started = false;
    const start = () => {
      if (disposed || started) return;
      started = true;
      void store.start();
    };
    const unsubscribe = session.subscribe?.(event => {
      if (event === 'signed-out') {
        store.stop();
        started = false;
      } else start();
    });
    void session
      .hasSession()
      .then(authorized => {
        if (authorized) start();
      })
      .catch(() => {});
    const online = () => {
      if (started) void store.retry();
    };
    const focus = () => {
      void store.refresh();
    };
    const scheme = globalThis.matchMedia?.('(prefers-color-scheme: dark)');
    const reapply = () => {
      if (store.getSnapshot().preferences.theme === 'system') applyTheme('system');
    };
    window.addEventListener('online', online);
    window.addEventListener('focus', focus);
    scheme?.addEventListener('change', reapply);
    return () => {
      disposed = true;
      unsubscribe?.();
      store.stop();
      window.removeEventListener('online', online);
      window.removeEventListener('focus', focus);
      scheme?.removeEventListener('change', reapply);
    };
  }, [session, store]);
  return (
    <AccountPreferencesContext.Provider
      value={{
        ...snapshot,
        update: patch => {
          void store.update(patch);
        },
        retry: () => {
          void store.retry();
        },
      }}
    >
      {children}
    </AccountPreferencesContext.Provider>
  );
}
