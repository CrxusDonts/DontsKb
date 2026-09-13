import { useCallback, useSyncExternalStore } from 'react';

export type ReadingWidthPreference = 'standard' | 'wide';

export const readingWidthPreferenceKey = 'dontskb:reading-width';
export const readingWidthWillChangeEvent = 'dontskb:reading-width-will-change';
const listeners = new Set<() => void>();

export function readReadingWidthPreference(): ReadingWidthPreference {
  return globalThis.localStorage?.getItem(readingWidthPreferenceKey) === 'wide' ? 'wide' : 'standard';
}

export function setReadingWidthPreference(preference: ReadingWidthPreference) {
  if (readReadingWidthPreference() === preference) return;
  globalThis.dispatchEvent?.(new Event(readingWidthWillChangeEvent));
  globalThis.localStorage?.setItem(readingWidthPreferenceKey, preference);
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
  return [
    useSyncExternalStore(subscribe, readReadingWidthPreference),
    useCallback((next: ReadingWidthPreference) => setReadingWidthPreference(next), []),
  ];
}
