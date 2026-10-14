import type { AuthStorage } from '../features/auth/auth-storage';

export interface RuntimePlatform {
  kind: 'web' | 'desktop' | 'mobile';
  apiOrigin: string;
  fetch: typeof fetch;
  storage: AuthStorage;
  /** Receives serialized refresh-storage JSON, or null to remove it. */
  persistRefresh?: (value: string | null) => Promise<void>;
}

const browserPlatform: RuntimePlatform = {
  kind: 'web',
  get apiOrigin() {
    return window.location.origin;
  },
  fetch: (input, init) => globalThis.fetch(input, init),
  storage: {
    getItem: key => window.localStorage.getItem(key),
    setItem: (key, value) => window.localStorage.setItem(key, value),
    removeItem: key => window.localStorage.removeItem(key),
  },
};
let platform = browserPlatform;

export function getPlatform(): RuntimePlatform {
  return platform;
}

/** Bootstrap must configure the platform before importing auth or application modules. */
export function configurePlatform(value: RuntimePlatform): void {
  platform = value;
}
