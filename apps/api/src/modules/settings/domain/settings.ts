import { z } from 'zod';

const id = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[a-zA-Z0-9_.:-]+$/);
const modelId = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[^\s\x00-\x1f]+$/);
const secret = z.string().min(1).max(4096).nullable().optional();
export const endpointSchema = z
  .string()
  .url()
  .max(2048)
  .refine(value => {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash;
  }, 'A HTTPS URL without credentials, query or fragment is required');
export const modelSchema = z
  .object({
    id: modelId,
    name: z.string().trim().min(1).max(200),
    enabled: z.boolean(),
    supportsImages: z.boolean(),
    supportsReasoning: z.boolean(),
    contextWindow: z.number().int().min(1024).max(10_000_000),
    maxOutputTokens: z.number().int().min(1).max(1_000_000),
  })
  .strict()
  .refine(model => model.maxOutputTokens <= model.contextWindow, 'Output limit exceeds context window');
export const settingsSchema = z
  .object({
    connections: z
      .array(
        z
          .object({
            id,
            name: z.string().trim().min(1).max(200),
            baseUrl: endpointSchema,
            protocol: z.literal('responses'),
            enabled: z.boolean(),
            apiKey: secret,
            models: z.array(modelSchema).max(100),
          })
          .strict(),
      )
      .max(20),
    defaultModelId: modelId.nullable(),
    tavily: z
      .object({
        enabled: z.boolean(),
        apiKey: secret,
        searchDepth: z.enum(['basic', 'advanced']),
        maxResults: z.number().int().min(1).max(20),
        includeDomains: z.array(z.string().regex(/^(?:[a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}$/)).max(100),
        excludeDomains: z.array(z.string().regex(/^(?:[a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}$/)).max(100),
      })
      .strict(),
    langfuse: z
      .object({
        enabled: z.boolean(),
        baseUrl: z.enum([
          'https://cloud.langfuse.com',
          'https://us.cloud.langfuse.com',
          'https://jp.cloud.langfuse.com',
        ]),
        publicKey: secret,
        secretKey: secret,
        captureContent: z.boolean(),
      })
      .strict(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const connectionIds = value.connections.map(c => c.id);
    const modelIds = value.connections.flatMap(c => c.models.map(m => m.id));
    if (new Set(connectionIds).size !== connectionIds.length || new Set(modelIds).size !== modelIds.length) {
      ctx.addIssue({ code: 'custom', message: 'Connection and model IDs must be unique' });
    }
    if (
      value.defaultModelId !== null &&
      !value.connections.some(c => c.enabled && c.models.some(m => m.id === value.defaultModelId && m.enabled))
    ) {
      ctx.addIssue({ code: 'custom', message: 'Default model must be enabled on an enabled connection' });
    }
  });
export type SettingsInput = z.infer<typeof settingsSchema>;
export type RuntimeSettings = SettingsInput;
export function defaultSettings(): SettingsInput {
  return {
    connections: [
      {
        id: 'deepseek',
        name: 'DeepSeek',
        baseUrl: 'https://api.deepseek.com',
        protocol: 'responses',
        enabled: false,
        models: [
          {
            id: 'deepseek-v4-flash-vision-exp',
            name: 'DeepSeek V4 Flash Vision',
            enabled: true,
            supportsImages: true,
            supportsReasoning: true,
            contextWindow: 131072,
            maxOutputTokens: 8192,
          },
        ],
      },
    ],
    defaultModelId: null,
    tavily: { enabled: false, searchDepth: 'basic', maxResults: 5, includeDomains: [], excludeDomains: [] },
    langfuse: { enabled: false, baseUrl: 'https://cloud.langfuse.com', captureContent: false },
  };
}
export function redactSettings(value: SettingsInput) {
  return {
    ...value,
    connections: value.connections.map(({ apiKey, ...connection }) => ({
      ...connection,
      apiKeyConfigured: Boolean(apiKey),
    })),
    tavily: (({ apiKey, ...rest }) => ({ ...rest, apiKeyConfigured: Boolean(apiKey) }))(value.tavily),
    langfuse: (({ publicKey, secretKey, ...rest }) => ({
      ...rest,
      publicKeyConfigured: Boolean(publicKey),
      secretKeyConfigured: Boolean(secretKey),
    }))(value.langfuse),
  };
}
