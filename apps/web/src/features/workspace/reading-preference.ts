import { useCallback, useSyncExternalStore } from 'react';
import { useAccountPreferences } from '../../app/preference-context';

export type ReadingWidthPreference = 'standard' | 'wide';

export const readingWidthPreferenceKey = 'dontskb:reading-width';
export const readingWidthWillChangeEvent = 'dontskb:reading-width-will-change';
const listeners = new Set<() => void>();

export function readReadingWidthPreference(): ReadingWidthPreference {
  try {
    return globalThis.localStorage?.getItem(readingWidthPreferenceKey) === 'wide' ? 'wide' : 'standard';
  } catch {
    return 'standard';
  }
}

export function setReadingWidthPreference(preference: ReadingWidthPreference) {
  if (readReadingWidthPreference() === preference) return;
  globalThis.dispatchEvent?.(new Event(readingWidthWillChangeEvent));
  try {
    globalThis.localStorage?.setItem(readingWidthPreferenceKey, preference);
  } catch {
    /* Browser cache is optional. */
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const storage = (event: StorageEvent) => {
    if (event.key === readingWidthPreferenceKey) {
      globalThis.dispatchEvent?.(new Event(readingWidthWillChangeEvent));
      listener();
    }
  };
  globalThis.addEventListener?.('storage', storage);
  return () => {
    listeners.delete(listener);
    globalThis.removeEventListener?.('storage', storage);
  };
}

export function useReadingWidthPreference(): [ReadingWidthPreference, (next: ReadingWidthPreference) => void] {
  const account = useAccountPreferences();
  const local = useSyncExternalStore(subscribe, readReadingWidthPreference);
  return [
    account?.preferences.readingWidth ?? local,
    useCallback(
      (next: ReadingWidthPreference) => {
        if (account) account.update({ readingWidth: next });
        else setReadingWidthPreference(next);
      },
      [account],
    ),
  ];
}

export type ReadingFontPreference = 'sans' | 'serif';
export const readingFontPreferenceKey = 'dontskb:reading-font';
const fontListeners = new Set<() => void>();
export function readReadingFontPreference(): ReadingFontPreference {
  try {
    return globalThis.localStorage?.getItem(readingFontPreferenceKey) === 'serif' ? 'serif' : 'sans';
  } catch {
    return 'sans';
  }
}
function subscribeFont(listener: () => void) {
  fontListeners.add(listener);
  const storage = (event: StorageEvent) => {
    if (event.key === readingFontPreferenceKey) {
      globalThis.dispatchEvent?.(new Event(readingWidthWillChangeEvent));
      listener();
    }
  };
  globalThis.addEventListener?.('storage', storage);
  return () => {
    fontListeners.delete(listener);
    globalThis.removeEventListener?.('storage', storage);
  };
}
export function useReadingFontPreference(): [ReadingFontPreference, (next: ReadingFontPreference) => void] {
  const account = useAccountPreferences();
  const local = useSyncExternalStore(subscribeFont, readReadingFontPreference);
  return [
    account?.preferences.readingFont ?? local,
    useCallback(
      (next: ReadingFontPreference) => {
        if (account) account.update({ readingFont: next });
        else setReadingFontPreference(next);
      },
      [account],
    ),
  ];
}

export function setReadingFontPreference(next: ReadingFontPreference) {
  if (readReadingFontPreference() === next) return;
  globalThis.dispatchEvent?.(new Event(readingWidthWillChangeEvent));
  try {
    globalThis.localStorage?.setItem(readingFontPreferenceKey, next);
  } catch {
    /* Browser cache is optional. */
  }
  for (const listener of fontListeners) listener();
}
