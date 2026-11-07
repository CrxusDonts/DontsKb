import type { JavaSessionRecord, JavaSessionStore } from '@dontskb/sdk/java';
import { type ExclusiveLock, type StorageArea, TrustedStorage } from './storage';
/** 扩展只在可信上下文持久化12小时Java opaque会话；不认领旧JWT/refresh记录。 */
export class ExtensionSessionStore implements JavaSessionStore {
  private readonly local: TrustedStorage;
  constructor(
    local: StorageArea,
    _session: StorageArea | undefined,
    private lock: ExclusiveLock,
  ) {
    this.local = new TrustedStorage(local);
  }
  read() {
    return this.local.get<JavaSessionRecord>('session');
  }
  write(record: JavaSessionRecord) {
    return this.local.set('session', record);
  }
  clear() {
    return this.local.remove('session');
  }
  withExclusiveLock<T>(action: () => Promise<T>) {
    return this.lock('java-session', action);
  }
}
