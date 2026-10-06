import { getPlatform } from '../../platform/runtime';
import { authSession } from '../auth/auth-client';
import { refreshStorageKey } from '../auth/auth-storage';
import type { PendingPublication } from './publish-flow';

const prefix = 'dontskb:blog-operation:';
authSession.subscribe(event => {
  if (event !== 'signed-out') return;
  try {
    for (let index = sessionStorage.length - 1; index >= 0; index--) {
      const key = sessionStorage.key(index);
      if (key?.startsWith(prefix)) sessionStorage.removeItem(key);
    }
  } catch {
    /* browser storage may be disabled */
  }
});
export function publicationStorage(owner: string) {
  // Use the existing stable, non-secret login boundary; never persist tokens here.
  let boundary = 'unavailable';
  try {
    const value: unknown = JSON.parse(getPlatform().storage.getItem(refreshStorageKey) ?? 'null');
    if (value && typeof value === 'object' && 'sessionId' in value && typeof value.sessionId === 'string')
      boundary = value.sessionId;
  } catch {
    /* unavailable session storage */
  }
  const key = `${prefix}${boundary}:${owner}`;
  return {
    load(): PendingPublication | null {
      try {
        const value: unknown = JSON.parse(sessionStorage.getItem(key) ?? 'null');
        if (
          value &&
          typeof value === 'object' &&
          'previewId' in value &&
          'operationId' in value &&
          typeof value.previewId === 'string' &&
          typeof value.operationId === 'string' &&
          /^[a-f0-9-]{36}$/.test(value.previewId) &&
          /^[a-f0-9-]{36}$/.test(value.operationId)
        )
          return { previewId: value.previewId, operationId: value.operationId };
      } catch {
        /* invalid pending record */
      }
      return null;
    },
    save(value: PendingPublication | null) {
      if (value) sessionStorage.setItem(key, JSON.stringify(value));
      else sessionStorage.removeItem(key);
    },
  };
}
