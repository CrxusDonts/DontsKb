import type { paths } from '@dontskb/api-client';
export type Settings = paths['/api/v1/settings']['get']['responses'][200]['content']['application/json'];
export type SettingsInput = paths['/api/v1/settings']['put']['requestBody']['content']['application/json'];
export type Connection = SettingsInput['connections'][number];
export type ConfiguredModel = Connection['models'][number];
export type SettingsErrors = Record<string, string>;
export function secretPatch<T extends object>(value: T, key: string, text: string | null): T {
  const next = { ...value };
  if (text === '') Reflect.deleteProperty(next, key);
  else Reflect.set(next, key, text);
  return next;
}
export function editableSettings(value: Settings): SettingsInput {
  return {
    connections: value.connections.map(({ apiKeyConfigured: _, ...c }) => ({
      ...c,
      models: c.models.map(m => ({ ...m })),
    })),
    defaultModelId: value.defaultModelId,
    tavily: (({ apiKeyConfigured: _, ...v }) => ({
      ...v,
      includeDomains: [...v.includeDomains],
      excludeDomains: [...v.excludeDomains],
    }))(value.tavily),
    langfuse: (({ publicKeyConfigured: _, secretKeyConfigured: __, ...v }) => v)(value.langfuse),
  };
}
export function normalizeDefaultModel(value: SettingsInput): SettingsInput {
  return value.defaultModelId &&
    !value.connections.some(c => c.enabled && c.models.some(m => m.enabled && m.id === value.defaultModelId))
    ? { ...value, defaultModelId: null }
    : value;
}
export function newConfiguredModel(id = ''): ConfiguredModel {
  return {
    id,
    name: id,
    enabled: false,
    supportsImages: false,
    supportsReasoning: false,
    contextWindow: 32768,
    maxOutputTokens: 4096,
  };
}
export function validateSettings(form: SettingsInput, saved?: Settings): SettingsErrors {
  const errors: SettingsErrors = {};
  const seen = new Set<string>();
  form.connections.forEach((c, ci) => {
    const key = `connections.${ci}`;
    if (!c.name.trim() || c.name.length > 200) errors[`${key}.name`] = '填写 1–200 字的连接名称';
    try {
      const url = new URL(c.baseUrl);
      if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error();
    } catch {
      errors[`${key}.baseUrl`] = '使用 HTTPS 地址，不包含用户名、密码、查询参数或片段';
    }
    const old = saved?.connections.find(v => v.id === c.id);
    if (c.enabled && !c.apiKey && !(c.apiKey === undefined && old?.baseUrl === c.baseUrl && old.apiKeyConfigured))
      errors[`${key}.apiKey`] = '启用连接前请填写密钥；更换端点后需要重新填写';
    c.models.forEach((m, mi) => {
      const path = `${key}.models.${mi}`;
      if (!m.id.trim() || /\s/.test(m.id) || m.id.length > 200)
        errors[`${path}.id`] = '填写供应商模型 ID，不含空格，最多 200 字';
      else if (seen.has(m.id)) errors[`${path}.id`] = '模型 ID 重复，请保留一个配置';
      seen.add(m.id);
      if (!m.name.trim() || m.name.length > 200) errors[`${path}.name`] = '填写 1–200 字的显示名称';
      if (!Number.isInteger(m.contextWindow) || m.contextWindow < 1024 || m.contextWindow > 10_000_000)
        errors[`${path}.contextWindow`] = '上下文窗口须为 1,024–10,000,000 的整数';
      if (
        !Number.isInteger(m.maxOutputTokens) ||
        m.maxOutputTokens < 1 ||
        m.maxOutputTokens > 1_000_000 ||
        m.maxOutputTokens > m.contextWindow
      )
        errors[`${path}.maxOutputTokens`] = '输出须为正整数，不超过上下文窗口及 1,000,000';
    });
  });
  if (
    form.tavily.enabled &&
    !form.tavily.apiKey &&
    !(form.tavily.apiKey === undefined && saved?.tavily.apiKeyConfigured)
  )
    errors['tavily.apiKey'] = '启用网页检索前请配置密钥';
  if (!Number.isInteger(form.tavily.maxResults) || form.tavily.maxResults < 1 || form.tavily.maxResults > 20)
    errors['tavily.maxResults'] = '结果数须为 1–20 的整数';
  for (const key of ['includeDomains', 'excludeDomains'] as const)
    if (form.tavily[key].length > 100 || form.tavily[key].some(d => !/^(?:[a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}$/.test(d)))
      errors[`tavily.${key}`] = '每行填写一个域名（如 example.com），不包含协议或路径，最多 100 个';
  for (const key of ['publicKey', 'secretKey'] as const)
    if (
      form.langfuse.enabled &&
      !form.langfuse[key] &&
      !(
        form.langfuse[key] === undefined &&
        saved?.langfuse.baseUrl === form.langfuse.baseUrl &&
        saved.langfuse[`${key}Configured`]
      )
    )
      errors[`langfuse.${key}`] = '启用追踪或更换区域前请填写此密钥';
  return errors;
}
