import type { SessionAccessRecord, SessionRecord, SessionStore } from '@dontskb/sdk/browser';
import { type ExclusiveLock, type StorageArea, TrustedStorage } from './storage';
export class ExtensionSessionStore implements SessionStore {
  private readonly local: TrustedStorage;
  private readonly session: TrustedStorage | undefined;
  private access: SessionAccessRecord | null = null;
  constructor(
    local: StorageArea,
    session: StorageArea | undefined,
    private lock: ExclusiveLock,
  ) {
    this.local = new TrustedStorage(local);
    this.session = session ? new TrustedStorage(session) : undefined;
  }
  read() {
    return this.local.get<SessionRecord>('session');
  }
  write(record: SessionRecord) {
    return this.local.set('session', record);
  }
  async clear() {
    await this.clearAccess();
    await this.local.remove('session');
  }
  readAccess() {
    return this.session ? this.session.get<SessionAccessRecord>('access') : Promise.resolve(this.access);
  }
  async writeAccess(record: SessionAccessRecord) {
    if (this.session) await this.session.set('access', record);
    else this.access = structuredClone(record);
  }
  async clearAccess() {
    this.access = null;
    await this.session?.remove('access');
  }
  withExclusiveLock<T>(action: () => Promise<T>) {
    return this.lock('session', action);
  }
}
