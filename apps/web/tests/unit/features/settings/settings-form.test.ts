import { describe, expect, it } from 'vitest';
import {
  editableSettings,
  normalizeDefaultModel,
  type Settings,
  secretPatch,
  validateSettings,
} from '../../../../src/features/settings/settings-form';

const saved: Settings = {
  encryptionAvailable: true,
  updatedAt: null,
  connections: [
    {
      id: 'connection',
      name: 'Example',
      baseUrl: 'https://example.com',
      enabled: true,
      protocol: 'responses',
      apiKeyConfigured: true,
      models: [
        {
          id: 'model',
          name: 'Model',
          enabled: true,
          supportsImages: true,
          supportsReasoning: false,
          contextWindow: 32768,
          maxOutputTokens: 4096,
        },
      ],
    },
  ],
  defaultModelId: 'model',
  tavily: {
    enabled: true,
    apiKeyConfigured: true,
    searchDepth: 'basic',
    maxResults: 5,
    includeDomains: [],
    excludeDomains: [],
  },
  langfuse: {
    enabled: true,
    baseUrl: 'https://jp.cloud.langfuse.com',
    publicKeyConfigured: true,
    secretKeyConfigured: true,
    captureContent: false,
  },
};
describe('settings editing', () => {
  it('keeps saved keys omitted while editing unrelated fields; clear and replacement are explicit', () => {
    const form = editableSettings(saved);
    expect(form.connections[0]).not.toHaveProperty('apiKey');
    expect(form.tavily).not.toHaveProperty('apiKeyConfigured');
    expect(form.langfuse).not.toHaveProperty('publicKey');
    expect(form.langfuse).not.toHaveProperty('secretKey');
    const replaced = secretPatch(form.tavily, 'apiKey', 'new-value');
    expect(replaced.apiKey).toBe('new-value');
    expect(secretPatch(replaced, 'apiKey', '')).not.toHaveProperty('apiKey');
    expect(secretPatch(replaced, 'apiKey', null).apiKey).toBeNull();
    expect(validateSettings(form, saved)).toEqual({});
  });
  it('requires fresh secrets when a provider endpoint or Langfuse region changes', () => {
    const form = editableSettings(saved);
    form.connections[0]!.baseUrl = 'https://different.example.com';
    form.langfuse.baseUrl = 'https://cloud.langfuse.com';
    const errors = validateSettings(form, saved);
    expect(errors['connections.0.apiKey']).toBeDefined();
    expect(errors['langfuse.publicKey']).toBeDefined();
    expect(errors['langfuse.secretKey']).toBeDefined();
    expect(saved.connections[0]!.baseUrl).toBe('https://example.com');
  });
  it('unsets unavailable defaults after connection/model removal or disable', () => {
    const form = editableSettings(saved);
    expect(normalizeDefaultModel(form).defaultModelId).toBe('model');
    form.connections[0]!.models[0]!.enabled = false;
    expect(normalizeDefaultModel(form).defaultModelId).toBeNull();
    expect(normalizeDefaultModel({ ...editableSettings(saved), connections: [] }).defaultModelId).toBeNull();
  });
  it('reports errors at the affected fields for output limits and domain filters', () => {
    const form = editableSettings(saved);
    form.connections[0]!.models[0]!.maxOutputTokens = 1_000_000;
    form.tavily.includeDomains = ['https://example.com'];
    form.tavily.maxResults = 0;
    const errors = validateSettings(form, saved);
    expect(errors['connections.0.models.0.maxOutputTokens']).toBeDefined();
    expect(errors['tavily.includeDomains']).toBeDefined();
    expect(errors['tavily.maxResults']).toBeDefined();
  });
});
