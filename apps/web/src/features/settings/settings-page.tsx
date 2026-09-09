import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useBlocker } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { useApiClient } from '../../app/providers';
import { confirmAction } from '../../ui/confirm-action';
import { DomainField, SecretField, SettingsField } from './settings-controls';
import { editableSettings, newConfiguredModel, normalizeDefaultModel, secretPatch, validateSettings, type SettingsInput, type SettingsErrors, type Connection } from './settings-form';
import './settings.css';

const sections = ['模型连接', '模型列表', '助手', '网络搜索', '观测'] as const;
type Section = typeof sections[number];
export function SettingsPage() {
  const api = useApiClient();
  const cache = useQueryClient();
  const query = useQuery({ queryKey: ['settings'], queryFn: async () => {
    const { data, error } = await api.GET('/api/v1/settings');
    if (error || !data) throw new Error('无法读取设置，请重试。'); return data;
  }});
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
  useEffect(() => { if (query.data && !dirty) setForm(editableSettings(query.data)); }, [query.data, dirty]);
  useBlocker({ disabled: !dirty, enableBeforeUnload: dirty, shouldBlockFn: async () => !(await confirmAction('设置尚未保存，离开将放弃本次更改。', { title: '放弃设置更改？' })) });
  function update(change: (value: SettingsInput) => SettingsInput) {
    if (busy) return;
    setForm(value => value ? normalizeDefaultModel(change(value)) : value); setDirty(true); setNotice(''); setProbes({}); setDiagnosticTraceId(null);
  }
  function connectionChange(index: number, change: (connection: Connection) => Connection) {
    update(v => ({ ...v, connections: v.connections.map((c, i) => i === index ? change(c) : c) }));
  }
  async function save() {
    if (!form || operation.current) return;
    const invalid = validateSettings(form, query.data); setErrors(invalid);
    if (Object.keys(invalid).length) {
      const first = Object.keys(invalid)[0]!;
      setSection(first.startsWith('tavily.') ? '网络搜索' : first.startsWith('langfuse.') ? '观测' : first.includes('.models.') ? '模型列表' : '模型连接');
      setNotice('请修正标出的字段后保存。'); return;
    }
    operation.current = true; setBusy('save'); setNotice('');
    try {
      const { data, error } = await api.PUT('/api/v1/settings', { body: form });
      if (error || !data) throw new Error('保存失败，请检查配置或稍后重试。');
      cache.setQueryData(['settings'], data); setForm(editableSettings(data)); setDirty(false); setNotice('设置已保存');
    } catch (error) { setNotice(error instanceof Error ? error.message : '保存失败，请重试。'); }
    finally { operation.current = false; setBusy(''); }
  }
  async function catalog(id: string) {
    if (operation.current || dirty) return; operation.current = true; setBusy(`catalog:${id}`); setNotice('');
    try {
      const { data, error } = await api.GET('/api/v1/settings/connections/{connectionId}/models', { params: { path: { connectionId: id } } });
      if (error || !data) throw new Error('目录读取失败，请检查已保存的连接和密钥。');
      setCatalogs(v => ({ ...v, [id]: data.models.map(m => m.id) }));
      setNotice(`已读取 ${data.models.length} 个模型。目录查询成功不代表 Responses 或工具调用兼容。`);
    } catch (error) { setNotice(error instanceof Error ? error.message : '目录读取失败。'); }
    finally { operation.current = false; setBusy(''); }
  }
  async function testModel(connectionId: string, modelId: string) {
    if (operation.current || dirty) return; operation.current = true;
    const id = `${connectionId}:${modelId}`; setBusy(id); setNotice('');
    try {
      const { data, error } = await api.POST('/api/v1/settings/connections/{connectionId}/test', { params: { path: { connectionId } }, body: { modelId } });
      if (error || !data) throw new Error('兼容性测试失败，请检查 Responses、流式文本和工具调用支持。');
      setProbes(v => ({ ...v, [id]: `流式文本与工具调用已通过 · ${new Date(data.checkedAt).toLocaleTimeString()}` }));
    } catch (error) { setProbes(v => ({ ...v, [id]: error instanceof Error ? error.message : '测试失败' })); }
    finally { operation.current = false; setBusy(''); }
  }
  async function testLangfuse() {
    if (operation.current || dirty) return; operation.current = true; setBusy('langfuse'); setNotice(''); setDiagnosticTraceId(null);
    try {
      const { data, error } = await api.POST('/api/v1/settings/langfuse/test');
      if (error || !data) throw new Error('诊断导出失败，请检查区域、密钥或稍后重试。');
      setProbes(v => ({ ...v, langfuse: `诊断已提交，请在 Langfuse 中确认 · ${new Date(data.checkedAt).toLocaleTimeString()}` }));
      setDiagnosticTraceId(data.traceId ?? null);
    } catch (error) { setProbes(v => ({ ...v, langfuse: error instanceof Error ? error.message : '诊断失败' })); }
    finally { operation.current = false; setBusy(''); }
  }
  const models = form?.connections.filter(c => c.enabled).flatMap(c => c.models.filter(m => m.enabled)) ?? [];
  const diagnosticsDisabled = Boolean(busy || dirty || !query.data?.encryptionAvailable);
  return <main className="settings-page">
    <aside className="settings-nav"><Link to="/">← 返回工作区</Link><h1>设置</h1>
      <nav aria-label="设置分类">{sections.map(name => <button type="button" key={name} aria-current={section === name ? 'page' : undefined} onClick={() => setSection(name)}>{name}</button>)}</nav>
    </aside>
    <section className="settings-content"><header><div><p className="settings-eyebrow">个人工作区</p><h2>{section}</h2></div><button type="button" className="settings-primary" disabled={!dirty || Boolean(busy) || !query.data?.encryptionAvailable} onClick={() => void save()}>{busy === 'save' ? '正在保存…' : '保存更改'}</button></header>
      <p className="settings-status" role="status">{notice || (dirty ? '有未保存的更改' : '')}</p>
      {query.isPending ? <p>正在读取设置…</p> : query.isError ? <p role="alert">无法读取设置。<button type="button" onClick={() => void query.refetch()}>重试</button></p> : null}
      {form && <fieldset className="settings-form" disabled={Boolean(busy)} aria-busy={Boolean(busy)}>
        {!query.data?.encryptionAvailable && <p className="settings-notice">服务器尚未设置配置加密密钥，暂时无法保存或测试服务配置。</p>}
        {section === '模型连接' && <><p className="settings-description">连接提供模型服务的端点。密钥仅在服务器使用，保存后不回显。</p>
          {form.connections.map((connection, index) => {
            const prefix = `connections.${index}`;
            const saved = query.data?.connections.find(c => c.id === connection.id);
            return <fieldset className="settings-card" key={connection.id}><legend>{connection.name || '新连接'}</legend>
              <label className="settings-toggle"><input type="checkbox" checked={connection.enabled} onChange={e => connectionChange(index, c => ({ ...c, enabled: e.target.checked }))} />启用连接</label>
              <SettingsField label="连接名称" error={errors[`${prefix}.name`]}>{props => <input {...props} value={connection.name} onChange={e => connectionChange(index, c => ({ ...c, name: e.target.value }))} />}</SettingsField>
              <SettingsField label="Base URL" error={errors[`${prefix}.baseUrl`]}>{props => <input {...props} type="url" value={connection.baseUrl} onChange={e => connectionChange(index, c => ({ ...c, baseUrl: e.target.value }))} />}</SettingsField>
              <p className="settings-hint">协议：Responses · 修改端点需要重新填写密钥</p>
              <SecretField label="API Key" configured={Boolean(saved?.apiKeyConfigured && saved.baseUrl === connection.baseUrl)} value={connection.apiKey} error={errors[`${prefix}.apiKey`]} onChange={text => connectionChange(index, c => secretPatch(c, 'apiKey', text))} />
              <button type="button" className="settings-danger" onClick={() => update(v => ({ ...v, connections: v.connections.filter(c => c.id !== connection.id) }))}>移除连接及模型</button>
            </fieldset>;
          })}
          <button type="button" disabled={form.connections.length >= 20} onClick={() => update(v => ({ ...v, connections: [...v.connections, { id: crypto.randomUUID(), name: '新连接', baseUrl: 'https://', protocol: 'responses', enabled: false, models: [] }] }))}>添加连接</button>
        </>}
        {section === '模型列表' && <><p className="settings-description">手动添加或读取供应商目录。能力配置由你指定，目录查询不会自动验证兼容性。</p>{dirty && <p className="settings-hint">先保存更改，再读取目录或运行测试。</p>}
          {form.connections.map((c, ci) => <fieldset className="settings-card" key={c.id}><legend>{c.name}</legend>
            <div className="settings-actions"><button type="button" disabled={diagnosticsDisabled || !query.data?.connections.find(v => v.id === c.id)?.apiKeyConfigured} onClick={() => void catalog(c.id)}>{busy === `catalog:${c.id}` ? '读取目录…' : '读取模型目录'}</button>
              {catalogs[c.id] && <label>从目录添加<select value="" disabled={c.models.length >= 100} onChange={e => { if (e.target.value) connectionChange(ci, entry => ({ ...entry, models: [...entry.models, newConfiguredModel(e.target.value)] })); }}><option value="">选择模型…</option>{catalogs[c.id]!.map(id => <option key={id} value={id} disabled={form.connections.some(entry => entry.models.some(model => model.id === id))}>{id}</option>)}</select></label>}
            </div>
            {c.models.map((m, mi) => {
              const prefix = `connections.${ci}.models.${mi}`;
              const change = (patch: Partial<typeof m>) => connectionChange(ci, entry => ({ ...entry, models: entry.models.map((model, j) => j === mi ? { ...model, ...patch } : model) }));
              const probeId = `${c.id}:${m.id}`;
              return <div className="settings-model" key={mi}>
                <SettingsField label="模型 ID" error={errors[`${prefix}.id`]}>{props => <input {...props} value={m.id} onChange={e => change({ id: e.target.value })} />}</SettingsField>
                <SettingsField label="显示名称" error={errors[`${prefix}.name`]}>{props => <input {...props} value={m.name} onChange={e => change({ name: e.target.value })} />}</SettingsField>
                <label className="settings-toggle"><input type="checkbox" checked={m.enabled} onChange={e => change({ enabled: e.target.checked })} />启用模型</label>
                <details open={Boolean(errors[`${prefix}.contextWindow`] || errors[`${prefix}.maxOutputTokens`]) || undefined}><summary>能力与输出限制</summary>
                  <SettingsField label="上下文窗口" error={errors[`${prefix}.contextWindow`]}>{props => <input {...props} type="number" min={1024} max={10000000} value={m.contextWindow} onChange={e => change({ contextWindow: Number(e.target.value) })} />}</SettingsField>
                  <SettingsField label="最大输出" error={errors[`${prefix}.maxOutputTokens`]}>{props => <input {...props} type="number" min={1} max={1000000} value={m.maxOutputTokens} onChange={e => change({ maxOutputTokens: Number(e.target.value) })} />}</SettingsField>
                  <label className="settings-toggle"><input type="checkbox" checked={m.supportsImages} onChange={e => change({ supportsImages: e.target.checked })} />图片输入</label><label className="settings-toggle"><input type="checkbox" checked={m.supportsReasoning} onChange={e => change({ supportsReasoning: e.target.checked })} />推理能力</label>
                </details>
                <p className="settings-hint">测试将发起两次可能计费的模型请求，分别检查流式文本与简单工具调用。仅发送诊断文本。</p>
                <div className="settings-actions"><button type="button" disabled={diagnosticsDisabled || !m.id || !query.data?.connections.find(v => v.id === c.id)?.apiKeyConfigured} onClick={() => void testModel(c.id, m.id)}>{busy === probeId ? '测试中…' : '测试模型（2 次请求）'}</button><button type="button" className="settings-danger" onClick={() => connectionChange(ci, entry => ({ ...entry, models: entry.models.filter((_, index) => index !== mi) }))}>移除模型</button></div>
                <p className="settings-hint" role="status">{probes[probeId] ?? '尚未验证当前模型配置'}</p>
              </div>;
            })}
            <button type="button" disabled={c.models.length >= 100} onClick={() => connectionChange(ci, entry => ({ ...entry, models: [...entry.models, newConfiguredModel()] }))}>手动添加模型</button>
          </fieldset>)}
        </>}
        {section === '助手' && <div className="settings-card"><SettingsField label="默认模型">{props => <select {...props} value={form.defaultModelId ?? ''} onChange={e => update(v => ({ ...v, defaultModelId: e.target.value || null }))}><option value="">请选择模型</option>{models.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select>}</SettingsField><p className="settings-hint">这里只显示已启用连接中的已启用模型。移除或禁用默认模型后，需要重新选择。</p><p className="settings-hint">正式内容修改会先显示提案，由你确认后应用。</p></div>}
        {section === '网络搜索' && <div className="settings-card"><h3>Tavily</h3><label className="settings-toggle"><input type="checkbox" checked={form.tavily.enabled} onChange={e => update(v => ({ ...v, tavily: { ...v.tavily, enabled: e.target.checked } }))} />启用网页检索</label>
          <SecretField label="API Key" configured={Boolean(query.data?.tavily.apiKeyConfigured)} value={form.tavily.apiKey} error={errors['tavily.apiKey']} onChange={text => update(v => ({ ...v, tavily: secretPatch(v.tavily, 'apiKey', text) }))} />
          <SettingsField label="搜索深度">{props => <select {...props} value={form.tavily.searchDepth} onChange={e => update(v => ({ ...v, tavily: { ...v.tavily, searchDepth: e.target.value as 'basic' | 'advanced' } }))}><option value="basic">基础</option><option value="advanced">深入</option></select>}</SettingsField>
          <SettingsField label="最多结果数" error={errors['tavily.maxResults']}>{props => <input {...props} type="number" min={1} max={20} value={form.tavily.maxResults} onChange={e => update(v => ({ ...v, tavily: { ...v.tavily, maxResults: Number(e.target.value) } }))} />}</SettingsField>
          <DomainField label="仅搜索这些域名（可留空）" value={form.tavily.includeDomains} error={errors['tavily.includeDomains']} onChange={domains => update(v => ({ ...v, tavily: { ...v.tavily, includeDomains: domains } }))} />
          <DomainField label="排除这些域名（可留空）" value={form.tavily.excludeDomains} error={errors['tavily.excludeDomains']} onChange={domains => update(v => ({ ...v, tavily: { ...v.tavily, excludeDomains: domains } }))} />
        </div>}
        {section === '观测' && <div className="settings-card"><h3>Langfuse Cloud</h3><p>诊断运行耗时、模型用量和工具状态。历史对话仍由知识库存储。</p><label className="settings-toggle"><input type="checkbox" checked={form.langfuse.enabled} onChange={e => update(v => ({ ...v, langfuse: { ...v.langfuse, enabled: e.target.checked } }))} />启用云端追踪</label>
          <SettingsField label="数据区域">{props => <select {...props} value={form.langfuse.baseUrl} onChange={e => update(v => ({ ...v, langfuse: { ...v.langfuse, baseUrl: e.target.value as SettingsInput['langfuse']['baseUrl'] } }))}><option value="https://jp.cloud.langfuse.com">日本</option><option value="https://cloud.langfuse.com">欧盟</option><option value="https://us.cloud.langfuse.com">美国</option></select>}</SettingsField>
          <p className="settings-hint">更换区域需要重新填写该区域项目的两项密钥。</p>
          {(['publicKey', 'secretKey'] as const).map(key => <SecretField key={key} label={key === 'publicKey' ? 'Public Key' : 'Secret Key'} configured={Boolean(query.data?.langfuse.baseUrl === form.langfuse.baseUrl && query.data.langfuse[`${key}Configured`])} value={form.langfuse[key]} error={errors[`langfuse.${key}`]} onChange={text => update(v => ({ ...v, langfuse: secretPatch(v.langfuse, key, text) }))} />)}
          <label className="settings-toggle"><input type="checkbox" aria-describedby="capture-content-description" checked={form.langfuse.captureContent} onChange={e => update(v => ({ ...v, langfuse: { ...v.langfuse, captureContent: e.target.checked } }))} />记录输入输出</label>
          <p id="capture-content-description" className="settings-hint">默认关闭，仅导出关联信息、耗时、用量与状态。开启后会将用户问题、文章片段、模型输入输出和工具参数与结果中的文字内容上传到 Langfuse Cloud；文字可能包含敏感信息。内容会脱敏并按大小截断，不采集图片字节或模型隐藏推理。</p>
          <p className="settings-hint">删除知识库会话不会删除云端 traces；云端保留与删除请在 Langfuse 项目中管理。</p>
          {dirty && <p className="settings-hint">先保存更改，再测试诊断导出。</p>}
          <button type="button" disabled={diagnosticsDisabled || !query.data?.langfuse.publicKeyConfigured || !query.data.langfuse.secretKeyConfigured} onClick={() => void testLangfuse()}>{busy === 'langfuse' ? '发送诊断…' : '发送无正文诊断'}</button><p className="settings-hint" role="status">{probes.langfuse}</p>{diagnosticTraceId && <><p className="settings-hint">诊断 ID：{diagnosticTraceId}</p><button type="button" onClick={() => void navigator.clipboard.writeText(diagnosticTraceId)}>复制诊断 ID</button></>}
        </div>}
      </fieldset>}
    </section>
  </main>;
}
