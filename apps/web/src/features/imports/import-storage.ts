import { authSession } from '../auth/auth-client';
import type { PendingStore } from './import-api';
export function createImportPendingStore(): PendingStore {
  const key = `dontskb:backend-import:v1:${authSession.sessionBoundary() ?? 'unavailable'}`;
  return {
    load() {
      const value: unknown = JSON.parse(sessionStorage.getItem(key) ?? 'null');
      if (value === null) return null;
      if (
        typeof value !== 'object' ||
        !('operationId' in value) ||
        !('digest' in value) ||
        typeof value.operationId !== 'string' ||
        !/^[a-f0-9-]{36}$/.test(value.operationId) ||
        typeof value.digest !== 'string' ||
        !/^[a-f0-9]{64}$/.test(value.digest)
      )
        throw new Error('本地导入收据记录无效，请先检查工作区，避免重复导入。');
      return { operationId: value.operationId, digest: value.digest };
    },
    save(value) {
      if (value) sessionStorage.setItem(key, JSON.stringify(value));
      else sessionStorage.removeItem(key);
    },
  };
}
