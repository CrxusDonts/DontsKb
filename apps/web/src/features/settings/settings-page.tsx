import {
  ArrowLeftIcon,
  ChartLineIcon,
  GlobeIcon,
  PlugsConnectedIcon,
  SparkleIcon,
  SquaresFourIcon,
  TerminalWindowIcon,
} from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useBlocker } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { useApiClient } from '../../app/providers';
import { queryKeys } from '../../app/query-keys';
import { BrandSelect } from '../../ui/brand-select';
import { Button } from '../../ui/button';
import { confirmAction } from '../../ui/confirm-action';
import { DeviceSessionsSection } from './device-sessions';
import { DomainField, SecretField, SettingsField } from './settings-controls';
import {
  type Connection,
  editableSettings,
  newConfiguredModel,
  normalizeDefaultModel,
  type SettingsErrors,
  type SettingsInput,
  secretPatch,
  validateSettings,
} from './settings-form';

const sections = ['模型连接', '模型列表', '助手', '网络搜索', '观测', '已授权 CLI'] as const;
type Section = (typeof sections)[number];
const sectionIcons = {
  '模型连接': PlugsConnectedIcon,
  '模型列表': SquaresFourIcon,
  '助手': SparkleIcon,
  '网络搜索': GlobeIcon,
  '观测': ChartLineIcon,
  '已授权 CLI': TerminalWindowIcon,
};
export function SettingsPage() {
  const api = useApiClient();
  const cache = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.settings,
    queryFn: async () => {
      const { data, error } = await api.GET('/api/v1/settings');
      if (error || !data) throw new Error('无法读取设置，请重试。');
      return data;
    },
  });
  const [form, setForm] = useState<SettingsInput | null>(null);
  const [section, setSection] = useState<Section>('模型连接');
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState('');
  const operation = useRef(false);
  const [notice, setNotice] = useState('');
  const [errors, setErrors] = useState<SettingsErrors>({});
  const [catalogs, setCatalogs] = useState<Record<string, string[]>>({});
  const [probes, setProbes] = useState<Record<string, string>>({});
  const [diagnosticTraceId, setDiagnosticTraceId] = useState<string | null>(null);
  useEffect(() => {
    if (query.data && !dirty) setForm(editableSettings(query.data));
  }, [query.data, dirty]);
  useBlocker({
    disabled: !dirty,
    enableBeforeUnload: dirty,
    shouldBlockFn: async () =>
      !(await confirmAction('设置尚未保存，离开将放弃本次更改。', {
        title: '放弃设置更改？',
        cancelLabel: '保留并继续设置',
      })),
  });
  function update(change: (value: SettingsInput) => SettingsInput) {
    if (busy) return;
    setForm(value => (value ? normalizeDefaultModel(change(value)) : value));
    setDirty(true);
    setNotice('');
    setProbes({});
    setDiagnosticTraceId(null);
  }
  function connectionChange(index: number, change: (connection: Connection) => Connection) {
    update(v => ({ ...v, connections: v.connections.map((c, i) => (i === index ? change(c) : c)) }));
  }
  async function save() {
    if (!form || operation.current) return;
    const invalid = validateSettings(form, query.data);
    setErrors(invalid);
    if (Object.keys(invalid).length) {
      const first = Object.keys(invalid)[0]!;
      setSection(
        first.startsWith('tavily.')
          ? '网络搜索'
          : first.startsWith('langfuse.')
            ? '观测'
            : first.includes('.models.')
              ? '模型列表'
              : '模型连接',
      );
      setNotice('请修正标出的字段后保存。');
      return;
    }
    operation.current = true;
    setBusy('save');
    setNotice('');
    try {
      const { data, error } = await api.PUT('/api/v1/settings', { body: form });
      if (error || !data) throw new Error('保存失败，请检查配置或稍后重试。');
      cache.setQueryData(queryKeys.settings, data);
      setForm(editableSettings(data));
      setDirty(false);
      setNotice('设置已保存');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '保存失败，请重试。');
    } finally {
      operation.current = false;
      setBusy('');
    }
  }
  async function catalog(id: string) {
    if (operation.current || dirty) return;
    operation.current = true;
    setBusy(`catalog:${id}`);
    setNotice('');
    try {
      const { data, error } = await api.GET('/api/v1/settings/connections/{connectionId}/models', {
        params: { path: { connectionId: id } },
      });
      if (error || !data) throw new Error('目录读取失败，请检查已保存的连接和密钥。');
      setCatalogs(v => ({ ...v, [id]: data.models.map(m => m.id) }));
      setNotice(`已读取 ${data.models.length} 个模型。目录查询成功不代表 Responses 或工具调用兼容。`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '目录读取失败。');
    } finally {
      operation.current = false;
      setBusy('');
    }
  }
  async function testModel(connectionId: string, modelId: string) {
    if (operation.current || dirty) return;
    operation.current = true;
    const id = `${connectionId}:${modelId}`;
    setBusy(id);
    setNotice('');
    try {
      const { data, error } = await api.POST('/api/v1/settings/connections/{connectionId}/test', {
        params: { path: { connectionId } },
        body: { modelId },
      });
      if (error || !data) throw new Error('兼容性测试失败，请检查 Responses、流式文本和工具调用支持。');
      setProbes(v => ({ ...v, [id]: `流式文本与工具调用已通过 · ${new Date(data.checkedAt).toLocaleTimeString()}` }));
    } catch (error) {
      setProbes(v => ({ ...v, [id]: error instanceof Error ? error.message : '测试失败' }));
    } finally {
      operation.current = false;
      setBusy('');
    }
  }
  async function testLangfuse() {
    if (operation.current || dirty) return;
    operation.current = true;
    setBusy('langfuse');
    setNotice('');
    setDiagnosticTraceId(null);
    try {
      const { data, error } = await api.POST('/api/v1/settings/langfuse/test');
      if (error || !data) throw new Error('诊断导出失败，请检查区域、密钥或稍后重试。');
      setProbes(v => ({
        ...v,
        langfuse: `诊断已提交，请在 Langfuse 中确认 · ${new Date(data.checkedAt).toLocaleTimeString()}`,
      }));
      setDiagnosticTraceId(data.traceId ?? null);
    } catch (error) {
      setProbes(v => ({ ...v, langfuse: error instanceof Error ? error.message : '诊断失败' }));
    } finally {
      operation.current = false;
      setBusy('');
    }
  }
  const models = form?.connections.filter(c => c.enabled).flatMap(c => c.models.filter(m => m.enabled)) ?? [];
  const diagnosticsDisabled = Boolean(busy || dirty || !query.data?.encryptionAvailable);
  return (
    <main className="grid h-dvh grid-cols-1 overflow-y-auto bg-surface text-foreground md:grid-cols-[216px_minmax(0,1fr)] lg:grid-cols-[240px_minmax(0,1fr)]">
      <aside className="min-w-0 self-start border-b border-subtle bg-panel px-4 py-4 md:sticky md:top-0 md:h-dvh md:border-r md:border-b-0 md:px-5 md:py-7">
        <Link
          className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm text-muted no-underline transition-colors hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          to="/"
        >
          <ArrowLeftIcon size={16} aria-hidden="true" />
          返回工作区
        </Link>
        <h1 className="mx-2 mt-4 mb-4 text-xl font-semibold tracking-tight md:mt-8 md:mb-6">设置</h1>
        <nav className="flex gap-1 overflow-x-auto pb-1 md:grid md:overflow-visible" aria-label="设置分类">
          {sections.map(name => {
            const Icon = sectionIcons[name];
            return (
              <Button
                variant="ghost"
                className="min-h-11 shrink-0 justify-start gap-3 whitespace-nowrap px-3 text-muted aria-[current=page]:bg-selected aria-[current=page]:font-semibold aria-[current=page]:text-foreground"
                type="button"
                key={name}
                aria-current={section === name ? 'page' : undefined}
                onClick={() => setSection(name)}
              >
                <Icon size={19} aria-hidden="true" weight={section === name ? 'fill' : 'regular'} />
                {name}
              </Button>
            );
          })}
        </nav>
      </aside>
      <section className="min-w-0 px-4 pb-12 md:px-8 lg:px-12">
        <header className="sticky top-0 z-10 -mx-4 flex items-center justify-between gap-4 border-b border-subtle bg-surface px-4 py-4 md:-mx-8 md:px-8 md:py-6 lg:-mx-12 lg:px-12">
          <div className="min-w-0">
            <p className="m-0 text-xs font-medium text-subtle">个人工作区</p>
            <h2 className="mt-1 mb-0 text-xl font-semibold tracking-tight md:text-2xl">{section}</h2>
          </div>
          <Button
            type="button"
            variant="primary"
            className="min-h-11 shrink-0"
            disabled={!dirty || Boolean(busy) || !query.data?.encryptionAvailable}
            onClick={() => void save()}
          >
            {busy === 'save' ? '正在保存…' : '保存更改'}
          </Button>
        </header>
        <p className="my-3 min-h-6 max-w-3xl text-sm leading-relaxed text-muted" role="status">
          {notice || (dirty ? '有未保存的更改' : '')}
        </p>
        {query.isPending ? (
          <p>正在读取设置…</p>
        ) : query.isError ? (
          <p role="alert">
            无法读取设置。
            <Button type="button" onClick={() => void query.refetch()}>
              重试
            </Button>
          </p>
        ) : null}
        {form && (
          <fieldset
            className="m-0 min-w-0 max-w-3xl border-0 p-0 disabled:opacity-80"
            disabled={Boolean(busy)}
            aria-busy={Boolean(busy)}
          >
            {!query.data?.encryptionAvailable && (
              <p className="mb-5 rounded-lg border border-subtle bg-panel px-4 py-3 text-sm leading-relaxed text-muted">
                服务器尚未设置配置加密密钥，暂时无法保存或测试服务配置。
              </p>
            )}
            {section === '模型连接' && (
              <>
                <p className="mt-0 mb-6 text-sm leading-7 text-muted">
                  连接提供模型服务的端点。密钥仅在服务器使用，保存后不回显。
                </p>
                {form.connections.map((connection, index) => {
                  const prefix = `connections.${index}`;
                  const saved = query.data?.connections.find(c => c.id === connection.id);
                  return (
                    <fieldset
                      className="mb-6 min-w-0 rounded-xl border border-subtle bg-raised p-4 sm:p-6"
                      key={connection.id}
                    >
                      <legend className="px-2 text-sm font-semibold">{connection.name || '新连接'}</legend>
                      <label className="my-3 flex min-h-11 items-center gap-3 text-sm text-foreground">
                        <input
                          className="size-4 shrink-0 accent-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2"
                          type="checkbox"
                          checked={connection.enabled}
                          onChange={e => connectionChange(index, c => ({ ...c, enabled: e.target.checked }))}
                        />
                        启用连接
                      </label>
                      <SettingsField label="连接名称" error={errors[`${prefix}.name`]}>
                        {props => (
                          <input
                            {...props}
                            value={connection.name}
                            onChange={e => connectionChange(index, c => ({ ...c, name: e.target.value }))}
                          />
                        )}
                      </SettingsField>
                      <SettingsField label="Base URL" error={errors[`${prefix}.baseUrl`]}>
                        {props => (
                          <input
                            {...props}
                            type="url"
                            value={connection.baseUrl}
                            onChange={e => connectionChange(index, c => ({ ...c, baseUrl: e.target.value }))}
                          />
                        )}
                      </SettingsField>
                      <p className="my-3 break-words text-xs leading-6 text-muted">
                        协议：Responses · 修改端点需要重新填写密钥
                      </p>
                      <SecretField
                        label="API Key"
                        configured={Boolean(saved?.apiKeyConfigured && saved.baseUrl === connection.baseUrl)}
                        value={connection.apiKey}
                        error={errors[`${prefix}.apiKey`]}
                        onChange={text => connectionChange(index, c => secretPatch(c, 'apiKey', text))}
                      />
                      <Button
                        type="button"
                        variant="danger"
                        onClick={() =>
                          update(v => ({ ...v, connections: v.connections.filter(c => c.id !== connection.id) }))
                        }
                      >
                        移除连接及模型
                      </Button>
                    </fieldset>
                  );
                })}
                <Button
                  type="button"
                  disabled={form.connections.length >= 20}
                  onClick={() =>
                    update(v => ({
                      ...v,
                      connections: [
                        ...v.connections,
                        {
                          id: crypto.randomUUID(),
                          name: '新连接',
                          baseUrl: 'https://',
                          protocol: 'responses',
                          enabled: false,
                          models: [],
                        },
                      ],
                    }))
                  }
                >
                  添加连接
                </Button>
              </>
            )}
            {section === '模型列表' && (
              <>
                <p className="mt-0 mb-6 text-sm leading-7 text-muted">
                  手动添加或读取供应商目录。能力配置由你指定，目录查询不会自动验证兼容性。
                </p>
                {dirty && (
                  <p className="my-3 break-words text-xs leading-6 text-muted">先保存更改，再读取目录或运行测试。</p>
                )}
                {form.connections.map((c, ci) => (
                  <fieldset className="mb-6 min-w-0 rounded-xl border border-subtle bg-raised p-4 sm:p-6" key={c.id}>
                    <legend className="px-2 text-sm font-semibold">{c.name}</legend>
                    <div className="my-3 flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        disabled={
                          diagnosticsDisabled || !query.data?.connections.find(v => v.id === c.id)?.apiKeyConfigured
                        }
                        onClick={() => void catalog(c.id)}
                      >
                        {busy === `catalog:${c.id}` ? '读取目录…' : '读取模型目录'}
                      </Button>
                      {catalogs[c.id] && (
                        <label className="grid min-w-0 flex-1 gap-2 text-sm">
                          从目录添加
                          <BrandSelect
                            className="w-full"
                            aria-label={`从${c.name}目录添加模型`}
                            value=""
                            disabled={c.models.length >= 100}
                            onValueChange={modelId => {
                              if (modelId)
                                connectionChange(ci, entry => ({
                                  ...entry,
                                  models: [...entry.models, newConfiguredModel(modelId)],
                                }));
                            }}
                          >
                            <option value="">选择模型…</option>
                            {catalogs[c.id]!.map(id => (
                              <option
                                key={id}
                                value={id}
                                disabled={form.connections.some(entry => entry.models.some(model => model.id === id))}
                              >
                                {id}
                              </option>
                            ))}
                          </BrandSelect>
                        </label>
                      )}
                    </div>
                    {c.models.map((m, mi) => {
                      const prefix = `connections.${ci}.models.${mi}`;
                      const change = (patch: Partial<typeof m>) =>
                        connectionChange(ci, entry => ({
                          ...entry,
                          models: entry.models.map((model, j) => (j === mi ? { ...model, ...patch } : model)),
                        }));
                      const probeId = `${c.id}:${m.id}`;
                      return (
                        <div className="my-5 min-w-0 rounded-lg border border-subtle bg-panel p-4" key={mi}>
                          <SettingsField label="模型 ID" error={errors[`${prefix}.id`]}>
                            {props => <input {...props} value={m.id} onChange={e => change({ id: e.target.value })} />}
                          </SettingsField>
                          <SettingsField label="显示名称" error={errors[`${prefix}.name`]}>
                            {props => (
                              <input {...props} value={m.name} onChange={e => change({ name: e.target.value })} />
                            )}
                          </SettingsField>
                          <label className="my-3 flex min-h-11 items-center gap-3 text-sm text-foreground">
                            <input
                              className="size-4 shrink-0 accent-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2"
                              type="checkbox"
                              checked={m.enabled}
                              onChange={e => change({ enabled: e.target.checked })}
                            />
                            启用模型
                          </label>
                          <details
                            open={
                              Boolean(errors[`${prefix}.contextWindow`] || errors[`${prefix}.maxOutputTokens`]) ||
                              undefined
                            }
                          >
                            <summary className="cursor-pointer rounded-md py-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
                              能力与输出限制
                            </summary>
                            <SettingsField label="上下文窗口" error={errors[`${prefix}.contextWindow`]}>
                              {props => (
                                <input
                                  {...props}
                                  type="number"
                                  min={1024}
                                  max={10000000}
                                  value={m.contextWindow}
                                  onChange={e => change({ contextWindow: Number(e.target.value) })}
                                />
                              )}
                            </SettingsField>
                            <SettingsField label="最大输出" error={errors[`${prefix}.maxOutputTokens`]}>
                              {props => (
                                <input
                                  {...props}
                                  type="number"
                                  min={1}
                                  max={1000000}
                                  value={m.maxOutputTokens}
                                  onChange={e => change({ maxOutputTokens: Number(e.target.value) })}
                                />
                              )}
                            </SettingsField>
                            <label className="my-3 flex min-h-11 items-center gap-3 text-sm text-foreground">
                              <input
                                className="size-4 shrink-0 accent-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2"
                                type="checkbox"
                                checked={m.supportsImages}
                                onChange={e => change({ supportsImages: e.target.checked })}
                              />
                              图片输入
                            </label>
                            <label className="my-3 flex min-h-11 items-center gap-3 text-sm text-foreground">
                              <input
                                className="size-4 shrink-0 accent-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2"
                                type="checkbox"
                                checked={m.supportsReasoning}
                                onChange={e => change({ supportsReasoning: e.target.checked })}
                              />
                              推理能力
                            </label>
                          </details>
                          <p className="my-3 break-words text-xs leading-6 text-muted">
                            测试将发起两次可能计费的模型请求，分别检查流式文本与简单工具调用。仅发送诊断文本。
                          </p>
                          <div className="my-3 flex flex-wrap items-center gap-2">
                            <Button
                              type="button"
                              disabled={
                                diagnosticsDisabled ||
                                !m.id ||
                                !query.data?.connections.find(v => v.id === c.id)?.apiKeyConfigured
                              }
                              onClick={() => void testModel(c.id, m.id)}
                            >
                              {busy === probeId ? '测试中…' : '测试模型（2 次请求）'}
                            </Button>
                            <Button
                              type="button"
                              variant="danger"
                              onClick={() =>
                                connectionChange(ci, entry => ({
                                  ...entry,
                                  models: entry.models.filter((_, index) => index !== mi),
                                }))
                              }
                            >
                              移除模型
                            </Button>
                          </div>
                          <p className="my-3 break-words text-xs leading-6 text-muted" role="status">
                            {probes[probeId] ?? '尚未验证当前模型配置'}
                          </p>
                        </div>
                      );
                    })}
                    <Button
                      type="button"
                      disabled={c.models.length >= 100}
                      onClick={() =>
                        connectionChange(ci, entry => ({ ...entry, models: [...entry.models, newConfiguredModel()] }))
                      }
                    >
                      手动添加模型
                    </Button>
                  </fieldset>
                ))}
              </>
            )}
            {section === '助手' && (
              <div className="mb-6 min-w-0 rounded-xl border border-subtle bg-raised p-4 sm:p-6">
                <SettingsField label="默认模型">
                  {props => (
                    <BrandSelect
                      {...props}
                      aria-label="默认模型"
                      className="w-full"
                      value={form.defaultModelId ?? ''}
                      onValueChange={modelId => update(v => ({ ...v, defaultModelId: modelId || null }))}
                    >
                      <option value="">请选择模型</option>
                      {models.map(m => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </BrandSelect>
                  )}
                </SettingsField>
                <p className="my-3 break-words text-xs leading-6 text-muted">
                  这里只显示已启用连接中的已启用模型。移除或禁用默认模型后，需要重新选择。
                </p>
                <p className="my-3 break-words text-xs leading-6 text-muted">
                  正式内容修改会先显示提案，由你确认后应用。
                </p>
              </div>
            )}
            {section === '网络搜索' && (
              <div className="mb-6 min-w-0 rounded-xl border border-subtle bg-raised p-4 sm:p-6">
                <h3 className="mt-0 mb-4 text-base font-semibold">Tavily</h3>
                <label className="my-3 flex min-h-11 items-center gap-3 text-sm text-foreground">
                  <input
                    className="size-4 shrink-0 accent-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2"
                    type="checkbox"
                    checked={form.tavily.enabled}
                    onChange={e => update(v => ({ ...v, tavily: { ...v.tavily, enabled: e.target.checked } }))}
                  />
                  启用网页检索
                </label>
                <SecretField
                  label="API Key"
                  configured={Boolean(query.data?.tavily.apiKeyConfigured)}
                  value={form.tavily.apiKey}
                  error={errors['tavily.apiKey']}
                  onChange={text => update(v => ({ ...v, tavily: secretPatch(v.tavily, 'apiKey', text) }))}
                />
                <SettingsField label="搜索深度">
                  {props => (
                    <BrandSelect
                      {...props}
                      aria-label="搜索深度"
                      className="w-full"
                      value={form.tavily.searchDepth}
                      onValueChange={searchDepth =>
                        update(v => ({
                          ...v,
                          tavily: { ...v.tavily, searchDepth: searchDepth as 'basic' | 'advanced' },
                        }))
                      }
                    >
                      <option value="basic">基础</option>
                      <option value="advanced">深入</option>
                    </BrandSelect>
                  )}
                </SettingsField>
                <SettingsField label="最多结果数" error={errors['tavily.maxResults']}>
                  {props => (
                    <input
                      {...props}
                      type="number"
                      min={1}
                      max={20}
                      value={form.tavily.maxResults}
                      onChange={e =>
                        update(v => ({ ...v, tavily: { ...v.tavily, maxResults: Number(e.target.value) } }))
                      }
                    />
                  )}
                </SettingsField>
                <DomainField
                  label="仅搜索这些域名（可留空）"
                  value={form.tavily.includeDomains}
                  error={errors['tavily.includeDomains']}
                  onChange={domains => update(v => ({ ...v, tavily: { ...v.tavily, includeDomains: domains } }))}
                />
                <DomainField
                  label="排除这些域名（可留空）"
                  value={form.tavily.excludeDomains}
                  error={errors['tavily.excludeDomains']}
                  onChange={domains => update(v => ({ ...v, tavily: { ...v.tavily, excludeDomains: domains } }))}
                />
              </div>
            )}
            {section === '观测' && (
              <div className="mb-6 min-w-0 rounded-xl border border-subtle bg-raised p-4 sm:p-6">
                <h3 className="mt-0 mb-4 text-base font-semibold">Langfuse Cloud</h3>
                <p className="text-sm leading-7 text-muted">
                  诊断运行耗时、模型用量和工具状态。历史对话仍由知识库存储。
                </p>
                <label className="my-3 flex min-h-11 items-center gap-3 text-sm text-foreground">
                  <input
                    className="size-4 shrink-0 accent-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2"
                    type="checkbox"
                    checked={form.langfuse.enabled}
                    onChange={e => update(v => ({ ...v, langfuse: { ...v.langfuse, enabled: e.target.checked } }))}
                  />
                  启用云端追踪
                </label>
                <SettingsField label="数据区域">
                  {props => (
                    <BrandSelect
                      {...props}
                      aria-label="数据区域"
                      className="w-full"
                      value={form.langfuse.baseUrl}
                      onValueChange={baseUrl =>
                        update(v => ({
                          ...v,
                          langfuse: { ...v.langfuse, baseUrl: baseUrl as SettingsInput['langfuse']['baseUrl'] },
                        }))
                      }
                    >
                      <option value="https://jp.cloud.langfuse.com">日本</option>
                      <option value="https://cloud.langfuse.com">欧盟</option>
                      <option value="https://us.cloud.langfuse.com">美国</option>
                    </BrandSelect>
                  )}
                </SettingsField>
                <p className="my-3 break-words text-xs leading-6 text-muted">
                  更换区域需要重新填写该区域项目的两项密钥。
                </p>
                {(['publicKey', 'secretKey'] as const).map(key => (
                  <SecretField
                    key={key}
                    label={key === 'publicKey' ? 'Public Key' : 'Secret Key'}
                    configured={Boolean(
                      query.data?.langfuse.baseUrl === form.langfuse.baseUrl && query.data.langfuse[`${key}Configured`],
                    )}
                    value={form.langfuse[key]}
                    error={errors[`langfuse.${key}`]}
                    onChange={text => update(v => ({ ...v, langfuse: secretPatch(v.langfuse, key, text) }))}
                  />
                ))}
                <label className="my-3 flex min-h-11 items-center gap-3 text-sm text-foreground">
                  <input
                    className="size-4 shrink-0 accent-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2"
                    type="checkbox"
                    aria-describedby="capture-content-description"
                    checked={form.langfuse.captureContent}
                    onChange={e =>
                      update(v => ({ ...v, langfuse: { ...v.langfuse, captureContent: e.target.checked } }))
                    }
                  />
                  记录输入输出
                </label>
                <p id="capture-content-description" className="my-3 break-words text-xs leading-6 text-muted">
                  默认关闭，仅导出关联信息、耗时、用量与状态。开启后会将用户问题、文章片段、模型输入输出和工具参数与结果中的文字内容上传到
                  Langfuse Cloud；文字可能包含敏感信息。内容会脱敏并按大小截断，不采集图片字节或模型隐藏推理。
                </p>
                <p className="my-3 break-words text-xs leading-6 text-muted">
                  删除知识库会话不会删除云端 traces；云端保留与删除请在 Langfuse 项目中管理。
                </p>
                {dirty && <p className="my-3 break-words text-xs leading-6 text-muted">先保存更改，再测试诊断导出。</p>}
                <Button
                  type="button"
                  disabled={
                    diagnosticsDisabled ||
                    !query.data?.langfuse.publicKeyConfigured ||
                    !query.data.langfuse.secretKeyConfigured
                  }
                  onClick={() => void testLangfuse()}
                >
                  {busy === 'langfuse' ? '发送诊断…' : '发送无正文诊断'}
                </Button>
                <p className="my-3 break-words text-xs leading-6 text-muted" role="status">
                  {probes.langfuse}
                </p>
                {diagnosticTraceId && (
                  <>
                    <p className="my-3 break-words text-xs leading-6 text-muted">诊断 ID：{diagnosticTraceId}</p>
                    <Button type="button" onClick={() => void navigator.clipboard.writeText(diagnosticTraceId)}>
                      复制诊断 ID
                    </Button>
                  </>
                )}
              </div>
            )}
          </fieldset>
        )}
        {section === '已授权 CLI' && <DeviceSessionsSection />}
      </section>
    </main>
  );
}
