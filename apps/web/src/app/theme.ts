import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { useAccountPreferences } from './preference-context';

export type ThemePreference = 'light' | 'dark' | 'system';

const themePreferenceKey = 'dontskb:theme';
const darkSchemeQuery = '(prefers-color-scheme: dark)';

const listeners = new Set<() => void>();

export function readThemePreference(): ThemePreference {
  let stored: string | null = null;
  try {
    stored = globalThis.localStorage?.getItem(themePreferenceKey) ?? null;
  } catch {
    /* Browser cache is optional. */
  }
  return stored === 'light' || stored === 'dark' ? stored : 'system';
}

export function resolveTheme(preference: ThemePreference): 'light' | 'dark' {
  if (preference !== 'system') {
    return preference;
  }
  return globalThis.matchMedia?.(darkSchemeQuery).matches ? 'dark' : 'light';
}

export function applyTheme(preference: ThemePreference = readThemePreference()) {
  const resolved = resolveTheme(preference);
  const bg = resolved === 'dark' ? '#0b0b0d' : '#f6f6f4';
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.background = bg;
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute('content', preference === 'system' ? 'light dark' : preference);
  }
  const themeColor = document.querySelector('meta[name="theme-color"]');
  if (themeColor) {
    themeColor.setAttribute('content', bg);
  }
}

export function setThemePreference(preference: ThemePreference) {
  try {
    if (preference === 'system') {
      globalThis.localStorage?.removeItem(themePreferenceKey);
    } else {
      globalThis.localStorage?.setItem(themePreferenceKey, preference);
    }
  } catch {
    /* Account preferences remain authoritative without browser storage. */
  }
  applyTheme(preference);
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const mediaQuery = globalThis.matchMedia?.(darkSchemeQuery);
  mediaQuery?.addEventListener('change', listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === themePreferenceKey) {
      applyTheme();
      listener();
    }
  };
  globalThis.window?.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    mediaQuery?.removeEventListener('change', listener);
    globalThis.window?.removeEventListener('storage', onStorage);
  };
}

export function useThemePreference(): [ThemePreference, (next: ThemePreference) => void] {
  const account = useAccountPreferences();
  const preference = useSyncExternalStore(subscribe, readThemePreference);

  // 跟随系统偏好时，系统切换需即时重算 data-theme
  useEffect(() => {
    if (preference !== 'system' || globalThis.matchMedia === undefined) {
      return undefined;
    }
    const mediaQuery = globalThis.matchMedia(darkSchemeQuery);
    const reapply = () => applyTheme('system');
    mediaQuery.addEventListener('change', reapply);
    return () => mediaQuery.removeEventListener('change', reapply);
  }, [preference]);

  const change = useCallback(
    (next: ThemePreference) => {
      if (account) account.update({ theme: next });
      else setThemePreference(next);
    },
    [account],
  );
  return [account?.preferences.theme ?? preference, change];
}
