import type { ActorContext } from '@dontskb/shared';
import { defaultSettings, redactSettings, settingsSchema, type SettingsInput } from '../domain/settings';

export interface SettingsCredentialCipher {
  readonly available: boolean;
  encrypt(plaintext: string, context: string): string;
  decrypt(envelope: string, context: string): string;
}

export interface SettingsStore {
  read(workspaceId: string): Promise<{ value: unknown; updatedAt: Date } | null>;
  write(workspaceId: string, value: unknown): Promise<Date>;
}
export class InvalidSettingsError extends Error {}
type StoredSettings = { version: 1; config: SettingsInput; secrets: Record<string, string> };
export class SettingsService {
  constructor(
    private readonly store: SettingsStore,
    private readonly cipher: SettingsCredentialCipher,
    private readonly env: Record<string, string | undefined> = {},
  ) {}
  private async load(
    workspaceId: string,
  ): Promise<{ config: SettingsInput; updatedAt: Date | null; secretFields?: string[] }> {
    const row = await this.store.read(workspaceId);
    if (!row) {
      const config = defaultSettings();
      if (this.cipher.available) {
        const connection = config.connections[0]!;
        if (this.env.DEEPSEEK_API_KEY) {
          connection.apiKey = this.env.DEEPSEEK_API_KEY;
          connection.enabled = true;
          config.defaultModelId = connection.models[0]!.id;
        }
        if (this.env.TAVILY_API_KEY) {
          config.tavily.apiKey = this.env.TAVILY_API_KEY;
          config.tavily.enabled = true;
        }
        config.langfuse.publicKey = this.env.LANGFUSE_PUBLIC_KEY;
        config.langfuse.secretKey = this.env.LANGFUSE_SECRET_KEY;
        const baseUrl = this.env.LANGFUSE_BASE_URL ?? this.env.LANGFUSE_HOST;
        if (
          baseUrl &&
          ['https://cloud.langfuse.com', 'https://us.cloud.langfuse.com', 'https://jp.cloud.langfuse.com'].includes(
            baseUrl,
          )
        )
          config.langfuse.baseUrl = baseUrl as SettingsInput['langfuse']['baseUrl'];
        config.langfuse.enabled = Boolean(config.langfuse.publicKey && config.langfuse.secretKey);
      }
      return { config, updatedAt: null };
    }
    const stored = row.value as StoredSettings;
    if (stored?.version !== 1 || !stored.secrets || typeof stored.secrets !== 'object')
      throw new InvalidSettingsError('Unsupported settings version');
    const config = settingsSchema.parse(stored.config);
    if (!this.cipher.available) {
      config.connections.forEach(c => {
        c.enabled = false;
      });
      config.defaultModelId = null;
      config.tavily.enabled = false;
      config.langfuse.enabled = false;
      return { config, updatedAt: row.updatedAt, secretFields: Object.keys(stored.secrets) };
    }
    const get = (field: string) =>
      stored.secrets[field] ? this.cipher.decrypt(stored.secrets[field], `${workspaceId}:${field}`) : undefined;
    config.connections.forEach(c => {
      c.apiKey = get(`connection:${c.id}`);
    });
    config.tavily.apiKey = get('tavily');
    config.langfuse.publicKey = get('langfuse:public');
    config.langfuse.secretKey = get('langfuse:secret');
    return { config, updatedAt: row.updatedAt };
  }
  async read(actor: ActorContext) {
    const { config, updatedAt, secretFields } = await this.load(actor.workspaceId);
    const safe = redactSettings(config);
    if (secretFields) {
      safe.connections.forEach(connection => {
        connection.apiKeyConfigured = secretFields.includes(`connection:${connection.id}`);
      });
      safe.tavily.apiKeyConfigured = secretFields.includes('tavily');
      safe.langfuse.publicKeyConfigured = secretFields.includes('langfuse:public');
      safe.langfuse.secretKeyConfigured = secretFields.includes('langfuse:secret');
    }
    return { ...safe, encryptionAvailable: this.cipher.available, updatedAt: updatedAt?.toISOString() ?? null };
  }
  async getRuntime(workspaceId: string): Promise<SettingsInput> {
    return (await this.load(workspaceId)).config;
  }
  async update(actor: ActorContext, input: unknown) {
    const parsed = settingsSchema.safeParse(input);
    if (!parsed.success) throw new InvalidSettingsError('Invalid settings configuration');
    if (!this.cipher.available) throw new InvalidSettingsError('Settings encryption key unavailable');
    const config = parsed.data;
    const previous = (await this.load(actor.workspaceId)).config;
    for (const connection of config.connections) {
      const old = previous.connections.find(c => c.id === connection.id);
      // Endpoint edits never silently reuse an old credential.
      if (connection.apiKey === undefined && old?.baseUrl === connection.baseUrl) connection.apiKey = old.apiKey;
      if (connection.enabled && !connection.apiKey)
        throw new InvalidSettingsError('Enabled connections require an API key');
    }
    if (config.tavily.apiKey === undefined) config.tavily.apiKey = previous.tavily.apiKey;
    if (config.langfuse.baseUrl === previous.langfuse.baseUrl) {
      if (config.langfuse.publicKey === undefined) config.langfuse.publicKey = previous.langfuse.publicKey;
      if (config.langfuse.secretKey === undefined) config.langfuse.secretKey = previous.langfuse.secretKey;
    }
    if (config.tavily.enabled && !config.tavily.apiKey) throw new InvalidSettingsError('Tavily requires an API key');
    if (config.langfuse.enabled && (!config.langfuse.publicKey || !config.langfuse.secretKey))
      throw new InvalidSettingsError('Langfuse requires both keys');
    const secrets: Record<string, string> = {};
    const put = (field: string, value: string | null | undefined) => {
      if (value) secrets[field] = this.cipher.encrypt(value, `${actor.workspaceId}:${field}`);
    };
    config.connections.forEach(c => {
      put(`connection:${c.id}`, c.apiKey);
      delete c.apiKey;
    });
    put('tavily', config.tavily.apiKey);
    delete config.tavily.apiKey;
    put('langfuse:public', config.langfuse.publicKey);
    delete config.langfuse.publicKey;
    put('langfuse:secret', config.langfuse.secretKey);
    delete config.langfuse.secretKey;
    await this.store.write(actor.workspaceId, { version: 1, config, secrets } satisfies StoredSettings);
    return this.read(actor);
  }
}
