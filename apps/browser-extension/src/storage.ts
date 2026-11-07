/** All callers are trusted extension pages. The worker alone owns application state. */
export interface StorageArea {
  get(key: string): Promise<Record<string, unknown>>;
  set(values: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
  setAccessLevel(options: { accessLevel: 'TRUSTED_CONTEXTS' }): Promise<void>;
}
export type ExclusiveLock = <T>(name: string, action: () => Promise<T>) => Promise<T>;
export const webLock: ExclusiveLock = async (name, action) => await navigator.locks.request(`dontskb:${name}`, action);
export class TrustedStorage {
  private ready: Promise<void>;
  constructor(readonly area: StorageArea) {
    this.ready = area.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  }
  private key(value: string) {
    return `dontskb.java.v1.${value}`;
  }
  async get<T>(key: string): Promise<T | null> {
    await this.ready;
    return ((await this.area.get(this.key(key)))[this.key(key)] as T | undefined) ?? null;
  }
  async set(key: string, value: unknown) {
    await this.ready;
    await this.area.set({ [this.key(key)]: value });
  }
  async remove(keys: string | string[]) {
    await this.ready;
    await this.area.remove(typeof keys === 'string' ? this.key(keys) : keys.map(key => this.key(key)));
  }
}
