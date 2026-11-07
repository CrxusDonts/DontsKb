export interface Preferences {
  theme: 'system' | 'light' | 'dark';
  readingFont: 'sans' | 'serif';
  readingWidth: 'standard' | 'wide';
}
export type PreferencePatch = Partial<Preferences>;
export type PreferenceResponse = Preferences & { userId: string; updatedAt?: string | null };
export interface PreferencesApi {
  read(): Promise<PreferenceResponse>;
  update(patch: PreferencePatch & { initializeOnly?: boolean }): Promise<PreferenceResponse>;
}
export interface PreferencesSnapshot {
  preferences: Preferences;
  ready: boolean;
  status: 'loading' | 'saving' | 'saved' | 'error';
  error: string | null;
}
const defaults: Preferences = { theme: 'system', readingFont: 'sans', readingWidth: 'standard' };
const legacyOwnerKey = 'dontskb:preferences:legacy-owner';
const pendingKey = (id: string) => `dontskb:preferences:pending:${id}`;
type StoragePort = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
function preferences(value: unknown): PreferencePatch {
  if (!value || typeof value !== 'object') return {};
  const input = value as Partial<Preferences>;
  return {
    ...(['system', 'light', 'dark'].includes(input.theme ?? '') ? { theme: input.theme! } : {}),
    ...(['sans', 'serif'].includes(input.readingFont ?? '') ? { readingFont: input.readingFont! } : {}),
    ...(['standard', 'wide'].includes(input.readingWidth ?? '') ? { readingWidth: input.readingWidth! } : {}),
  };
}
export class AccountPreferencesStore {
  private snapshot: PreferencesSnapshot;
  private readonly listeners = new Set<() => void>();
  private userId: string | null = null;
  private pending: PreferencePatch = {};
  private inFlight: PreferencePatch = {};
  private initializeOnly = false;
  private active = false;
  private generation = 0;
  private edits = 0;
  private refreshSequence = 0;
  private running: Promise<void> | null = null;
  constructor(
    private readonly api: PreferencesApi,
    private readonly storage: StoragePort,
    private readonly legacy: Preferences,
    private readonly apply: (value: Preferences) => void,
  ) {
    this.snapshot = { preferences: legacy, ready: false, status: 'loading', error: null };
  }
  getSnapshot = () => this.snapshot;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private publish(change: Partial<PreferencesSnapshot>) {
    this.snapshot = { ...this.snapshot, ...change };
    if (change.preferences) this.apply(change.preferences);
    for (const listener of this.listeners) listener();
  }
  private read(key: string) {
    try {
      return this.storage.getItem(key);
    } catch {
      return null;
    }
  }
  private write(key: string, value: string | null) {
    try {
      if (value === null) this.storage.removeItem(key);
      else this.storage.setItem(key, value);
    } catch {
      /* Database saving still works when browser storage is unavailable. */
    }
  }
  private persistPending() {
    const patch = { ...this.inFlight, ...this.pending };
    if (this.userId)
      this.write(
        pendingKey(this.userId),
        Object.keys(patch).length ? JSON.stringify({ patch, initializeOnly: this.initializeOnly }) : null,
      );
  }
  async start() {
    this.active = true;
    const generation = ++this.generation;
    this.publish({ ready: false, status: 'loading', error: null });
    try {
      if (this.running) await this.running;
      if (!this.active || generation !== this.generation) return;
      const response = await this.api.read();
      if (!this.active || generation !== this.generation) return;
      this.userId = response.userId;
      this.pending = {};
      this.inFlight = {};
      this.initializeOnly = false;
      try {
        const cache = JSON.parse(this.read(pendingKey(response.userId)) ?? 'null');
        this.pending = preferences(cache?.patch);
        this.initializeOnly = cache?.initializeOnly === true;
      } catch {
        /* Ignore malformed browser cache. */
      }
      const owner = this.read(legacyOwnerKey);
      if (response.updatedAt === null && !Object.keys(this.pending).length) {
        this.pending = owner === null ? this.legacy : defaults;
        this.initializeOnly = true;
      }
      if (owner === null) this.write(legacyOwnerKey, response.userId);
      this.persistPending();
      this.publish({
        preferences: { ...(preferences(response) as Preferences), ...this.pending },
        ready: true,
        status: Object.keys(this.pending).length ? 'saving' : 'saved',
      });
      await this.flush();
    } catch {
      if (this.active && generation === this.generation)
        this.publish({ ready: false, status: 'error', error: '无法读取账号偏好，请重试。' });
    }
  }
  stop() {
    this.active = false;
    this.generation++;
    this.publish({ ready: false });
  }
  update(patch: PreferencePatch) {
    if (!this.active || !this.snapshot.ready) return Promise.resolve();
    this.edits++;
    this.pending = { ...this.pending, ...patch };
    // A deliberate new choice supersedes an unconfirmed legacy initialization.
    this.initializeOnly = false;
    this.persistPending();
    this.publish({ preferences: { ...this.snapshot.preferences, ...patch }, status: 'saving', error: null });
    return this.flush();
  }
  private flush(): Promise<void> {
    if (this.running) return this.running;
    const generation = this.generation;
    const run = async () => {
      while (this.active && generation === this.generation && Object.keys(this.pending).length) {
        const patch = this.pending;
        const initializeOnly = this.initializeOnly;
        this.inFlight = patch;
        this.pending = {};
        try {
          const response = await this.api.update({ ...patch, ...(initializeOnly ? { initializeOnly: true } : {}) });
          if (!this.active || generation !== this.generation) return;
          if (response.userId !== this.userId) throw new Error('Account changed');
          this.inFlight = {};
          this.initializeOnly = false;
          this.persistPending();
          this.publish({
            preferences: { ...(preferences(response) as Preferences), ...this.pending },
            status: Object.keys(this.pending).length ? 'saving' : 'saved',
            error: null,
          });
        } catch {
          if (!this.active || generation !== this.generation) return;
          this.pending = { ...patch, ...this.pending };
          this.inFlight = {};
          this.persistPending();
          this.publish({ status: 'error', error: '偏好尚未保存到账号，请重试。' });
          return;
        }
      }
    };
    this.running = run().finally(() => {
      this.running = null;
    });
    return this.running;
  }
  async retry() {
    if (!this.snapshot.ready) return this.start();
    this.publish({ status: 'saving', error: null });
    if (Object.keys(this.pending).length) await this.flush();
    else await this.refresh();
  }
  async refresh() {
    if (!this.active || !this.snapshot.ready || this.running || Object.keys(this.pending).length) return;
    const generation = this.generation;
    const edits = this.edits;
    const sequence = ++this.refreshSequence;
    try {
      const response = await this.api.read();
      if (
        !this.active ||
        generation !== this.generation ||
        edits !== this.edits ||
        sequence !== this.refreshSequence ||
        response.userId !== this.userId
      )
        return;
      this.publish({ preferences: preferences(response) as Preferences, status: 'saved', error: null });
    } catch {
      if (this.active && generation === this.generation && edits === this.edits && sequence === this.refreshSequence)
        this.publish({ status: 'error', error: '无法同步账号偏好，请重试。' });
    }
  }
}
