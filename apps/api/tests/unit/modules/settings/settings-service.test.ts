import type { ActorContext } from '@dontskb/shared';
import { describe, expect, it } from 'vitest';
import { SettingsService, type SettingsStore } from '../../../../src/modules/settings/application/settings-service';
import { defaultSettings, settingsSchema } from '../../../../src/modules/settings/domain/settings';
import { CredentialCipher } from '../../../../src/modules/settings/infrastructure/credential-cipher';
import {
  isPublicAddress,
  resolvePublicEndpoint,
} from '../../../../src/modules/settings/infrastructure/safe-provider-fetch';

const actor = { workspaceId: 'workspace-one', userId: 'owner' } as ActorContext;
const key = Buffer.alloc(32, 7).toString('base64');
class MemoryStore implements SettingsStore {
  rows = new Map<string, { value: unknown; updatedAt: Date }>();
  async read(id: string) {
    return this.rows.get(id) ?? null;
  }
  async write(id: string, value: unknown) {
    const updatedAt = new Date();
    this.rows.set(id, { value: structuredClone(value), updatedAt });
    return updatedAt;
  }
}
function setup(env: Record<string, string> = {}) {
  const store = new MemoryStore();
  return { store, service: new SettingsService(store, new CredentialCipher(key), env) };
}
describe('settings encryption and redaction', () => {
  it('encrypts secrets at rest, reloads them only for runtime, and redacts every public response', async () => {
    const { store, service } = setup();
    const config = defaultSettings();
    config.connections[0]!.apiKey = 'provider-secret';
    config.tavily.apiKey = 'tavily-secret';
    config.langfuse.publicKey = 'public-value';
    config.langfuse.secretKey = 'langfuse-secret';
    const response = await service.update(actor, config);
    const persisted = JSON.stringify(store.rows.get(actor.workspaceId));
    for (const secret of ['provider-secret', 'tavily-secret', 'public-value', 'langfuse-secret']) {
      expect(persisted).not.toContain(secret);
      expect(JSON.stringify(response)).not.toContain(secret);
    }
    expect(response.connections[0]!.apiKeyConfigured).toBe(true);
    const runtime = await service.getRuntime(actor.workspaceId);
    expect(runtime.connections[0]!.apiKey).toBe('provider-secret');
    expect(runtime.langfuse.secretKey).toBe('langfuse-secret');
    expect(runtime.tavily.apiKey).toBe('tavily-secret');
  });
  it('retains omitted keys, clears null keys, never carries a key to a changed endpoint', async () => {
    const { service } = setup();
    const config = defaultSettings();
    config.connections[0]!.apiKey = 'original';
    await service.update(actor, config);
    delete config.connections[0]!.apiKey;
    expect((await service.update(actor, config)).connections[0]!.apiKeyConfigured).toBe(true);
    config.connections[0]!.baseUrl = 'https://example.org';
    expect((await service.update(actor, config)).connections[0]!.apiKeyConfigured).toBe(false);
    config.tavily.apiKey = 'search-secret';
    await service.update(actor, config);
    config.tavily.apiKey = null;
    expect((await service.update(actor, config)).tavily.apiKeyConfigured).toBe(false);
  });
  it('clears Langfuse credentials on a region change and preserves configured status without a master key', async () => {
    const { store, service } = setup();
    const config = defaultSettings();
    config.langfuse.publicKey = 'public';
    config.langfuse.secretKey = 'secret';
    await service.update(actor, config);
    const locked = new SettingsService(store, new CredentialCipher(undefined));
    expect((await locked.read(actor)).langfuse.secretKeyConfigured).toBe(true);
    expect((await locked.getRuntime(actor.workspaceId)).langfuse.secretKey).toBeUndefined();
    delete config.langfuse.publicKey;
    delete config.langfuse.secretKey;
    config.langfuse.baseUrl = 'https://us.cloud.langfuse.com';
    const response = await service.update(actor, config);
    expect(response.langfuse.secretKeyConfigured).toBe(false);
    expect(response.langfuse.publicKeyConfigured).toBe(false);
  });
  it('does not fall back to environment after settings were saved or secrets cleared', async () => {
    const { service } = setup({ DEEPSEEK_API_KEY: 'env-secret', TAVILY_API_KEY: 'env-tavily' });
    expect((await service.getRuntime(actor.workspaceId)).tavily.enabled).toBe(true);
    const config = defaultSettings();
    config.connections[0]!.apiKey = null;
    config.tavily.apiKey = null;
    await service.update(actor, config);
    expect((await service.getRuntime(actor.workspaceId)).connections[0]!.apiKey).toBeUndefined();
  });
  it('fails closed for enabled configurations without keys and missing master keys', async () => {
    const { store, service } = setup();
    const config = defaultSettings();
    config.connections[0]!.enabled = true;
    await expect(service.update(actor, config)).rejects.toThrow('require an API key');
    const disabled = new SettingsService(store, new CredentialCipher(undefined), { DEEPSEEK_API_KEY: 'env-secret' });
    expect((await disabled.read(actor)).encryptionAvailable).toBe(false);
    expect((await disabled.getRuntime(actor.workspaceId)).connections[0]!.enabled).toBe(false);
    await expect(disabled.update(actor, defaultSettings())).rejects.toThrow('encryption key unavailable');
  });
  it('authenticates ciphertext and binds credentials to workspace and field', () => {
    const cipher = new CredentialCipher(key);
    const envelope = cipher.encrypt('secret', 'workspace:provider');
    expect(cipher.decrypt(envelope, 'workspace:provider')).toBe('secret');
    expect(() => cipher.decrypt(envelope, 'another:provider')).toThrow('cannot be decrypted');
    expect(() =>
      new CredentialCipher(Buffer.alloc(32, 8).toString('base64')).decrypt(envelope, 'workspace:provider'),
    ).toThrow('cannot be decrypted');
    expect(() => cipher.decrypt(envelope.slice(0, -4) + 'AAAA', 'workspace:provider')).toThrow('cannot be decrypted');
  });
});
describe('settings validation and outbound endpoint protection', () => {
  it('rejects malformed model limits, unknown protocols, duplicate models and invalid defaults', () => {
    const config = defaultSettings();
    expect(settingsSchema.safeParse({ ...config, defaultModelId: 'missing' }).success).toBe(false);
    config.connections[0]!.models.push({ ...config.connections[0]!.models[0]! });
    expect(settingsSchema.safeParse(config).success).toBe(false);
    expect(
      settingsSchema.safeParse({
        ...defaultSettings(),
        connections: [{ ...defaultSettings().connections[0], protocol: 'chat-completions' }],
      }).success,
    ).toBe(false);
  });
  it.each(['http://example.org', 'https://user:secret@example.org', 'https://example.org?key=secret'])(
    'rejects unsafe configuration URL %s',
    baseUrl => {
      const config = defaultSettings();
      config.connections[0]!.baseUrl = baseUrl;
      expect(settingsSchema.safeParse(config).success).toBe(false);
    },
  );
  it.each([
    '127.0.0.1',
    '10.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '192.168.0.1',
    '100.64.0.1',
    '::1',
    '::ffff:127.0.0.1',
    'fd00::1',
    '2001:db8::1',
  ])('blocks private and reserved address %s', ip => expect(isPublicAddress(ip)).toBe(false));
  it('allows public addresses and rejects direct metadata endpoint without connecting', async () => {
    expect(isPublicAddress('8.8.8.8')).toBe(true);
    expect(isPublicAddress('2606:4700::1111')).toBe(true);
    await expect(resolvePublicEndpoint('https://169.254.169.254/latest/meta-data')).rejects.toThrow('not public');
  });
});
