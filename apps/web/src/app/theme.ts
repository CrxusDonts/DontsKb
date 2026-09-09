import { useCallback, useEffect, useSyncExternalStore } from 'react';

export type ThemePreference = 'light' | 'dark' | 'system';

const themePreferenceKey = 'dontskb:theme';
const darkSchemeQuery = '(prefers-color-scheme: dark)';

const listeners = new Set<() => void>();

export function readThemePreference(): ThemePreference {
  const stored = globalThis.localStorage?.getItem(themePreferenceKey);
  return stored === 'light' || stored === 'dark' ? stored : 'system';
}

export function resolveTheme(preference: ThemePreference): 'light' | 'dark' {
  if (preference !== 'system') {
    return preference;
  }
  return globalThis.matchMedia?.(darkSchemeQuery).matches ? 'dark' : 'light';
}

export function applyTheme(preference: ThemePreference = readThemePreference()) {
  document.documentElement.dataset.theme = resolveTheme(preference);
}

export function setThemePreference(preference: ThemePreference) {
  if (preference === 'system') {
    globalThis.localStorage?.removeItem(themePreferenceKey);
  } else {
    globalThis.localStorage?.setItem(themePreferenceKey, preference);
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
  return () => {
    listeners.delete(listener);
    mediaQuery?.removeEventListener('change', listener);
  };
}

export function useThemePreference(): [ThemePreference, (next: ThemePreference) => void] {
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

  return [preference, useCallback((next: ThemePreference) => setThemePreference(next), [])];
}
