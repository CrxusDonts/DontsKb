import {
  ArrowLeftIcon,
  CaretRightIcon,
  KeyIcon,
  ArrowsOutLineHorizontalIcon,
  DownloadSimpleIcon,
  GlobeIcon,
  MonitorIcon,
  MoonIcon,
  SparkleIcon,
  SunIcon,
  TerminalWindowIcon,
  UploadSimpleIcon,
} from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useBlocker, useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { useAccountPreferences } from '../../app/preference-context';
import { useApiClient } from '../../app/providers';
import { queryKeys } from '../../app/query-keys';
import { type ThemePreference, useThemePreference } from '../../app/theme';
import { Button } from '../../ui/button';
import { Checkbox } from '../../ui/checkbox';
import { Combobox } from '../../ui/combobox';
import { confirmAction } from '../../ui/confirm-action';
import { Input } from '../../ui/input';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import { Select } from '../../ui/select';
import { BlogSettings } from '../blog/blog-settings';
import { useDocumentApi } from '../documents/use-document';
import { ExportDialog } from '../exports/export-dialog';
import { ImportDialog } from '../imports/import-dialog';
import { useReadingFontPreference, useReadingWidthPreference } from '../workspace/reading-preference';
import { WorkspaceShell } from '../workspace/workspace-shell';
import { DeviceSessionsSection } from './device-sessions';
import './settings-page.css';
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

const sections = ['通用', 'AI 与助手', '数据管理', '连接与授权', '博客'] as const;
type Section = (typeof sections)[number];
const sectionIcons = {
  '博客': GlobeIcon,
  '通用': MonitorIcon,
  'AI 与助手': SparkleIcon,
  '数据管理': UploadSimpleIcon,
  '连接与授权': TerminalWindowIcon,
};
const aiTabs = ['模型管理', '网络搜索', '运行诊断'] as const;
type AiTab = (typeof aiTabs)[number];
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
  const documentApi = useDocumentApi();
  const navigate = useNavigate();
  const [theme, setTheme] = useThemePreference();
  const accountPreferences = useAccountPreferences();
  const [readingWidth, setReadingWidth] = useReadingWidthPreference();
  const [readingFont, setReadingFont] = useReadingFontPreference();
  const [section, setSection] = useState<Section>('通用');
  const [aiTab, setAiTab] = useState<AiTab>('模型管理');
  const [importOpen, setImportOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [transferNotice, setTransferNotice] = useState('');
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState('');
  const operation = useRef(false);
  const settingsForm = useRef<HTMLFieldSetElement>(null);
  const shouldFocusError = useRef(false);
  const [notice, setNotice] = useState('');
  const [errors, setErrors] = useState<SettingsErrors>({});
  const [catalogs, setCatalogs] = useState<Record<string, string[]>>({});
  const [probes, setProbes] = useState<Record<string, string>>({});
  const [diagnosticTraceId, setDiagnosticTraceId] = useState<string | null>(null);
  useEffect(() => {
    if (query.data && !dirty) setForm(editableSettings(query.data));
  }, [query.data, dirty]);
  useEffect(() => {
    if (!shouldFocusError.current) return;
    const field = settingsForm.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (!field) return;
    shouldFocusError.current = false;
    field.focus();
  }, [aiTab, errors, section]);
  useBlocker({
    disabled: !dirty,
    enableBeforeUnload: dirty,
    shouldBlockFn: async () =>
      !(await confirmAction('设置尚未保存，离开将放弃本次更改。', {
        title: '设置尚未保存',
        confirmLabel: '仍然离开',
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
      shouldFocusError.current = true;
      setSection('AI 与助手');
      setAiTab(first.startsWith('tavily.') ? '网络搜索' : first.startsWith('langfuse.') ? '运行诊断' : '模型管理');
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
  const showSave = section === 'AI 与助手' || dirty;
  const diagnosticReason = dirty
    ? '先保存更改，再测试诊断导出。'
    : !query.data?.langfuse.publicKeyConfigured || !query.data.langfuse.secretKeyConfigured
      ? '请填写 Public Key 和 Secret Key 并保存，再发送诊断。'
      : null;
  const content = (
    <div className="settings-page" data-settings-section={section}>
      <aside className="settings-sidebar">
        <Link className="settings-return" to="/">
          <ArrowLeftIcon size={16} aria-hidden="true" />
          返回工作区
        </Link>
        <h1 className="settings-sidebar-title">工作空间管理</h1>
        <nav className="settings-navigation" aria-label="设置分类">
          {sections.map(name => {
            const Icon = sectionIcons[name];
            return (
              <Button
                variant="ghost"
                className="settings-navigation-item"
                type="button"
                key={name}
                aria-current={section === name ? 'page' : undefined}
                onClick={() => setSection(name)}
              >
                <Icon size={19} aria-hidden="true" weight={section === name ? 'fill' : 'regular'} />
                <span>{name}</span>
                {section === name && (
                  <CaretRightIcon size={14} aria-hidden="true" className="settings-navigation-arrow" />
                )}
              </Button>
            );
          })}
        </nav>
        <div className="settings-navigation-note">
          <KeyIcon size={16} aria-hidden="true" />
          <strong>私有工作区</strong>
          <p>账号偏好会在设备间同步；服务配置需明确保存。</p>
        </div>
      </aside>
      <section className="settings-main">
        <header className="settings-header">
          <div className="min-w-0">
            <p className="settings-eyebrow">{section === 'AI 与助手' ? 'ENDPOINT & MODEL ENGINE HUB' : '个人工作区'}</p>
            <h2 className="settings-section-title">
              {section === '通用' ? '界面外观与排版参数' : section === 'AI 与助手' ? '模型与 AI 助手' : section}
            </h2>
            <p className="settings-section-description">
              {section === '通用'
                ? '为阅读和写作，留出适合自己的空间。'
                : section === 'AI 与助手'
                  ? '连接你使用的模型与服务，决定助手如何工作。'
                  : section === '数据管理'
                    ? '在工作区与文件之间迁移内容，提交前始终可以预览。'
                    : section === '连接与授权'
                      ? '查看并管理终端访问工作区的权限。'
                      : '从工作区到公开站点，管理每一次发布。'}
            </p>
          </div>
          {showSave ? (
            <div className="settings-save-actions">
              <Button
                type="button"
                variant="primary"
                className="min-h-11 shrink-0"
                disabled={!dirty || Boolean(busy) || !query.data?.encryptionAvailable}
                onClick={() => void save()}
              >
                {busy === 'save' ? '正在保存…' : '保存更改'}
              </Button>
            </div>
          ) : null}
        </header>
        {section === 'AI 与助手' ? (
          <nav className="mt-5 flex flex-wrap gap-1 border-b border-subtle pb-2" aria-label="AI 与助手分类">
            {aiTabs.map(tab => (
              <Button
                key={tab}
                type="button"
                variant="ghost"
                className="min-h-10 shrink-0 rounded-md px-4 text-muted aria-[current=page]:bg-selected aria-[current=page]:font-semibold aria-[current=page]:text-foreground"
                aria-current={aiTab === tab ? 'page' : undefined}
                onClick={() => setAiTab(tab)}
              >
                {tab}
              </Button>
            ))}
          </nav>
        ) : null}
        {section !== '博客' && (
          <p className="my-3 min-h-6 max-w-3xl text-sm leading-relaxed text-muted" role="status">
            {notice || (dirty ? '有未保存的服务配置更改' : '')}
          </p>
        )}
        {section === '博客' && <BlogSettings />}
        {section === 'AI 与助手' && query.isPending ? (
          <LoadingPlaceholder list label="正在读取设置…" />
        ) : section === 'AI 与助手' && query.isError ? (
          <p role="alert">
            无法读取设置。
            <Button type="button" onClick={() => void query.refetch()}>
              重试
            </Button>
          </p>
        ) : null}
        {(form || section === '通用') && section !== '博客' && (
          <fieldset
            ref={settingsForm}
            className="settings-form"
            disabled={section === 'AI 与助手' && Boolean(busy)}
            aria-busy={section === 'AI 与助手' && Boolean(busy)}
          >
            {section === 'AI 与助手' && !query.data?.encryptionAvailable && (
              <p className="mb-5 rounded-lg border border-subtle bg-panel px-4 py-3 text-sm leading-relaxed text-muted">
                服务器尚未设置配置加密密钥，暂时无法保存或测试服务配置。
              </p>
            )}
            {section === '通用' && (
              <div className="settings-preferences">
                {accountPreferences && (
                  <div
                    className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle py-3 text-sm text-muted"
                    role={accountPreferences.error ? 'alert' : 'status'}
                    aria-label="账号偏好保存状态"
                  >
                    <span>
                      {accountPreferences.error ??
                        (accountPreferences.status === 'loading'
                          ? '正在读取账号偏好…'
                          : accountPreferences.status === 'saving'
                            ? '正在保存到账号…'
                            : '偏好已保存到账号，登录其他设备后会同步。')}
                    </span>
                    {accountPreferences.error && (
                      <Button variant="ghost" size="sm" onClick={accountPreferences.retry}>
                        {accountPreferences.ready ? '重试保存偏好' : '重新读取偏好'}
                      </Button>
                    )}
                  </div>
                )}
                <section className="settings-card" aria-labelledby="theme-heading">
                  <h3 id="theme-heading" className="mt-0 mb-2 text-base font-semibold tracking-tight">
                    主题
                  </h3>
                  <p className="mt-0 mb-4 text-sm leading-7 text-muted">
                    选择后自动保存到账号；跟随系统会随当前设备设置自动切换。
                  </p>
                  <div className="settings-theme-choices" role="group" aria-label="主题">
                    {(
                      [
                        ['light', '浅色', SunIcon],
                        ['dark', '深色', MoonIcon],
                        ['system', '跟随系统', MonitorIcon],
                      ] as const
                    ).map(([value, label, Icon]) => (
                      <Button
                        key={value}
                        type="button"
                        variant="ghost"
                        className="settings-choice"
                        aria-pressed={theme === value}
                        disabled={accountPreferences !== null && !accountPreferences.ready}
                        onClick={() => setTheme(value as ThemePreference)}
                      >
                        <span className={`settings-theme-preview settings-theme-preview-${value}`} aria-hidden="true">
                          <span />
                          <span />
                          <span />
                        </span>
                        <span className="settings-choice-label">
                          <Icon size={18} aria-hidden="true" />
                          {label}
                        </span>
                      </Button>
                    ))}
                  </div>
                </section>
                <section className="settings-card" aria-labelledby="font-heading">
                  <h3 id="font-heading" className="mt-0 mb-2 text-base font-semibold">
                    正文字体
                  </h3>
                  <p className="mt-0 mb-4 text-sm leading-7 text-muted">
                    阅读和写作的字体偏好自动保存到账号。衬线使用当前设备已有字体。
                  </p>
                  <div className="settings-segmented" role="group" aria-label="正文字体">
                    {(['sans', 'serif'] as const).map(value => (
                      <Button
                        key={value}
                        type="button"
                        variant="ghost"
                        className="min-h-11 px-4 aria-pressed:bg-raised aria-pressed:text-accent"
                        aria-pressed={readingFont === value}
                        disabled={accountPreferences !== null && !accountPreferences.ready}
                        onClick={() => setReadingFont(value)}
                      >
                        {value === 'sans' ? '无衬线' : '衬线'}
                      </Button>
                    ))}
                  </div>
                  <p
                    className="mt-4 rounded-lg bg-panel p-4 text-base leading-7"
                    aria-label="正文字体预览"
                    data-reading-font={readingFont}
                  >
                    让文字安静地展开，在自己的节奏里记录想法。
                  </p>
                </section>
                <section className="settings-card" aria-labelledby="width-heading">
                  <h3 id="width-heading" className="mt-0 mb-2 text-base font-semibold tracking-tight">
                    正文宽度
                  </h3>
                  <p className="mt-0 mb-4 text-sm leading-7 text-muted">
                    宽度偏好自动保存到账号。标准适合连续阅读；宽版让正文使用更多可用空间。
                  </p>
                  <div className="settings-segmented" role="group" aria-label="正文宽度">
                    {(['standard', 'wide'] as const).map(value => (
                      <Button
                        key={value}
                        type="button"
                        variant="ghost"
                        className="settings-choice"
                        aria-pressed={readingWidth === value}
                        disabled={accountPreferences !== null && !accountPreferences.ready}
                        onClick={() => setReadingWidth(value)}
                      >
                        <ArrowsOutLineHorizontalIcon size={18} aria-hidden="true" />
                        {value === 'standard' ? '标准' : '宽版'}
                      </Button>
                    ))}
                  </div>
                  <div
                    className="mt-5 max-w-xl overflow-hidden rounded-lg bg-panel p-4"
                    aria-label={`正文宽度预览：${readingWidth === 'standard' ? '标准' : '宽版'}`}
                  >
                    <div
                      className={`mx-auto rounded-md bg-surface px-4 py-3 ${
                        readingWidth === 'standard' ? 'max-w-md' : 'max-w-none'
                      }`}
                    >
                      <div className="mb-2 h-2 w-1/3 rounded-full bg-[var(--text-muted)] opacity-45" />
                      <div className="grid gap-1.5" aria-hidden="true">
                        <span className="h-1.5 w-full rounded-full bg-[var(--border-subtle)]" />
                        <span className="h-1.5 w-5/6 rounded-full bg-[var(--border-subtle)]" />
                        <span className="h-1.5 w-3/4 rounded-full bg-[var(--border-subtle)]" />
                      </div>
                    </div>
                    <p className="mt-2 mb-0 text-center text-[0.8125rem] text-subtle">
                      {readingWidth === 'standard' ? '较短行宽，适合连续阅读' : '使用更多可用空间，适合图表与并列内容'}
                    </p>
                  </div>
                </section>
              </div>
            )}
            {section === '数据管理' && (
              <div className="settings-transfer-grid">
                <section className="settings-card">
                  <UploadSimpleIcon size={24} aria-hidden="true" className="text-accent" />
                  <h3 className="mb-2 text-base font-semibold">导入 Markdown</h3>
                  <p className="max-w-xl text-sm leading-7 text-muted">
                    导入 Markdown 文件、目录或 DontsKb 导出包，提交前先预览。
                  </p>
                  <Button
                    type="button"
                    className="min-h-11"
                    onClick={() => {
                      setTransferNotice('');
                      setImportOpen(true);
                    }}
                  >
                    选择要导入的内容
                  </Button>
                </section>
                <section className="settings-card">
                  <DownloadSimpleIcon size={24} aria-hidden="true" className="text-accent" />
                  <h3 className="mb-2 text-base font-semibold">导出 Markdown 与附件</h3>
                  <p className="max-w-xl text-sm leading-7 text-muted">
                    选择页面并下载可迁移的 ZIP，附件与页面结构一并保留。
                  </p>
                  <Button
                    type="button"
                    className="min-h-11"
                    onClick={() => {
                      setTransferNotice('');
                      setExportOpen(true);
                    }}
                  >
                    选择要导出的页面
                  </Button>
                </section>
                <p className="min-h-6 text-sm text-muted" role="status">
                  {transferNotice}
                </p>
              </div>
            )}
            {form && section === 'AI 与助手' && aiTab === '模型管理' && (
              <div className="settings-card-stack">
                <div className="settings-model-overview">
                  <section className="settings-card settings-default-model" aria-labelledby="default-model-heading">
                    <h3 id="default-model-heading" className="mt-0 mb-2 text-base font-semibold tracking-tight">
                      默认模型
                    </h3>
                    <p className="mt-0 mb-4 text-sm leading-7 text-muted">
                      助手默认使用已启用连接中的已启用模型。正式内容修改仍会先显示提案。
                    </p>
                    <SettingsField label="默认模型">
                      {props => (
                        <Combobox
                          {...props}
                          aria-label="默认模型"
                          className="w-full"
                          value={form.defaultModelId ?? ''}
                          onValueChange={modelId => update(v => ({ ...v, defaultModelId: modelId || null }))}
                        >
                          <option value="">请选择模型</option>
                          {models.map(model => (
                            <option key={model.id} value={model.id}>
                              {model.name}
                            </option>
                          ))}
                        </Combobox>
                      )}
                    </SettingsField>
                  </section>
                  <section className="settings-card settings-model-count">
                    <span>已启用提供方</span>
                    <strong>
                      {form.connections.filter(connection => connection.enabled).length}
                      <small> / {form.connections.length} 个连接</small>
                    </strong>
                    <p>{dirty ? '包含未保存的更改' : '来自已保存的配置'}</p>
                  </section>
                  <section className="settings-card settings-model-count">
                    <span>已启用模型</span>
                    <strong>
                      {models.length}
                      <small> 个模型</small>
                    </strong>
                    <p>兼容性需逐项验证</p>
                  </section>
                </div>
                <div>
                  <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                    <div>
                      <h3 className="m-0 text-base font-semibold">服务连接与模型</h3>
                      <p className="mt-1 mb-0 text-sm leading-7 text-muted">
                        连接配置默认收起；模型目录、启用状态和兼容性测试按连接分组。
                      </p>
                    </div>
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
                  </div>
                  {dirty ? (
                    <p className="my-3 text-xs leading-6 text-muted">先保存服务配置，再读取目录或运行测试。</p>
                  ) : null}
                  {form.connections.map((connection, connectionIndex) => {
                    const connectionPrefix = `connections.${connectionIndex}`;
                    const saved = query.data?.connections.find(item => item.id === connection.id);
                    const connectionHasError = Object.keys(errors).some(key => key.startsWith(`${connectionPrefix}.`));
                    const connectionReason = dirty
                      ? '先保存服务配置，再读取目录或运行测试。'
                      : !saved?.apiKeyConfigured
                        ? '请在连接配置中填写 API Key 并保存，再读取目录或测试模型。'
                        : null;
                    const connectionReasonId = `connection-action-help-${connection.id}`;
                    return (
                      <section className="settings-card settings-connection" key={connection.id}>
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <h4 className="m-0 text-base font-semibold">{connection.name || '新连接'}</h4>
                            <p className="mt-1 mb-0 break-all text-xs leading-6 text-muted">{connection.baseUrl}</p>
                          </div>
                          <span
                            className={`rounded-md px-2.5 py-1 text-xs ${connection.enabled ? 'bg-selected text-accent' : 'bg-panel text-muted'}`}
                          >
                            {connection.enabled ? '已启用' : '未启用'}
                          </span>
                        </div>
                        <details
                          className="mt-4 border-t border-subtle pt-2"
                          open={connectionHasError || connection.baseUrl === 'https://' || undefined}
                        >
                          <summary className="cursor-pointer rounded-md py-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
                            连接配置
                          </summary>
                          <label className="my-3 flex min-h-11 items-center gap-3 text-sm text-foreground">
                            <Checkbox
                              checked={connection.enabled}
                              onChange={event =>
                                connectionChange(connectionIndex, current => ({
                                  ...current,
                                  enabled: event.target.checked,
                                }))
                              }
                            />
                            启用连接
                          </label>
                          <SettingsField label="连接名称" error={errors[`${connectionPrefix}.name`]}>
                            {props => (
                              <Input
                                {...props}
                                value={connection.name}
                                onChange={event =>
                                  connectionChange(connectionIndex, current => ({
                                    ...current,
                                    name: event.target.value,
                                  }))
                                }
                              />
                            )}
                          </SettingsField>
                          <SettingsField label="Base URL" error={errors[`${connectionPrefix}.baseUrl`]}>
                            {props => (
                              <Input
                                {...props}
                                type="url"
                                value={connection.baseUrl}
                                onChange={event =>
                                  connectionChange(connectionIndex, current => ({
                                    ...current,
                                    baseUrl: event.target.value,
                                  }))
                                }
                              />
                            )}
                          </SettingsField>
                          <p className="my-3 text-xs leading-6 text-muted">
                            协议：Responses · 修改端点需要重新填写密钥
                          </p>
                          <SecretField
                            label="API Key"
                            configured={Boolean(saved?.apiKeyConfigured && saved.baseUrl === connection.baseUrl)}
                            value={connection.apiKey}
                            error={errors[`${connectionPrefix}.apiKey`]}
                            onChange={text =>
                              connectionChange(connectionIndex, current => secretPatch(current, 'apiKey', text))
                            }
                          />
                          <Button
                            type="button"
                            variant="danger"
                            onClick={() => {
                              void confirmAction(`将移除连接“${connection.name || '新连接'}”及其全部模型。`, {
                                title: '移除连接？',
                                confirmLabel: '移除连接及模型',
                                cancelLabel: '保留连接',
                              }).then(confirmed => {
                                if (confirmed)
                                  update(v => ({
                                    ...v,
                                    connections: v.connections.filter(item => item.id !== connection.id),
                                  }));
                              });
                            }}
                          >
                            移除连接及模型
                          </Button>
                        </details>
                        <div className="settings-connection-models mt-5 border-t border-subtle pt-5">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <h4 className="m-0 text-sm font-semibold">模型 · {connection.models.length}</h4>
                            <Button
                              type="button"
                              size="sm"
                              disabled={diagnosticsDisabled || !saved?.apiKeyConfigured}
                              aria-describedby={connectionReason ? connectionReasonId : undefined}
                              onClick={() => void catalog(connection.id)}
                            >
                              {busy === `catalog:${connection.id}` ? '读取目录…' : '读取模型目录'}
                            </Button>
                          </div>
                          {connectionReason && (
                            <p id={connectionReasonId} className="my-3 text-xs leading-6 text-muted">
                              {connectionReason}
                            </p>
                          )}
                          {catalogs[connection.id] ? (
                            <label className="mt-4 grid gap-2 text-sm">
                              从目录添加
                              <Combobox
                                className="w-full"
                                aria-label={`从${connection.name}目录添加模型`}
                                value=""
                                disabled={connection.models.length >= 100}
                                onValueChange={modelId => {
                                  if (modelId)
                                    connectionChange(connectionIndex, current => ({
                                      ...current,
                                      models: [...current.models, newConfiguredModel(modelId)],
                                    }));
                                }}
                              >
                                <option value="">选择模型…</option>
                                {catalogs[connection.id]!.map(id => (
                                  <option
                                    key={id}
                                    value={id}
                                    disabled={form.connections.some(item => item.models.some(model => model.id === id))}
                                  >
                                    {id}
                                  </option>
                                ))}
                              </Combobox>
                            </label>
                          ) : null}
                          {connection.models.map((model, modelIndex) => {
                            const modelPrefix = `${connectionPrefix}.models.${modelIndex}`;
                            const probeId = `${connection.id}:${model.id}`;
                            const changeModel = (patch: Partial<typeof model>) =>
                              connectionChange(connectionIndex, current => ({
                                ...current,
                                models: current.models.map((item, index) =>
                                  index === modelIndex ? { ...item, ...patch } : item,
                                ),
                              }));
                            return (
                              <details
                                className="settings-model-card"
                                key={`${model.id}-${modelIndex}`}
                                open={
                                  Boolean(
                                    errors[`${modelPrefix}.id`] ||
                                      errors[`${modelPrefix}.name`] ||
                                      errors[`${modelPrefix}.contextWindow`] ||
                                      errors[`${modelPrefix}.maxOutputTokens`],
                                  ) || undefined
                                }
                              >
                                <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
                                  <span className="settings-model-identity">
                                    <strong>{model.name || model.id || '未命名模型'}</strong>
                                    <small>model: {model.id || '尚未填写 ID'}</small>
                                    <span className="settings-model-capabilities">
                                      <span>上下文 {model.contextWindow.toLocaleString()}</span>
                                      <span>输出 {model.maxOutputTokens.toLocaleString()}</span>
                                      {model.supportsImages && <span>图片输入</span>}
                                      {model.supportsReasoning && <span>推理</span>}
                                    </span>
                                  </span>
                                  <span className="shrink-0 text-xs text-muted">
                                    {model.enabled ? '已启用' : '未启用'}
                                  </span>
                                </summary>
                                <div className="border-t border-subtle py-3">
                                  <SettingsField label="模型 ID" error={errors[`${modelPrefix}.id`]}>
                                    {props => (
                                      <Input
                                        {...props}
                                        value={model.id}
                                        onChange={event => changeModel({ id: event.target.value })}
                                      />
                                    )}
                                  </SettingsField>
                                  <SettingsField label="显示名称" error={errors[`${modelPrefix}.name`]}>
                                    {props => (
                                      <Input
                                        {...props}
                                        value={model.name}
                                        onChange={event => changeModel({ name: event.target.value })}
                                      />
                                    )}
                                  </SettingsField>
                                  <label className="my-3 flex min-h-11 items-center gap-3 text-sm">
                                    <Checkbox
                                      checked={model.enabled}
                                      onChange={event => changeModel({ enabled: event.target.checked })}
                                    />
                                    启用模型
                                  </label>
                                  <SettingsField label="上下文窗口" error={errors[`${modelPrefix}.contextWindow`]}>
                                    {props => (
                                      <Input
                                        {...props}
                                        type="number"
                                        min={1024}
                                        max={10000000}
                                        value={model.contextWindow}
                                        onChange={event => changeModel({ contextWindow: Number(event.target.value) })}
                                      />
                                    )}
                                  </SettingsField>
                                  <SettingsField label="最大输出" error={errors[`${modelPrefix}.maxOutputTokens`]}>
                                    {props => (
                                      <Input
                                        {...props}
                                        type="number"
                                        min={1}
                                        max={1000000}
                                        value={model.maxOutputTokens}
                                        onChange={event => changeModel({ maxOutputTokens: Number(event.target.value) })}
                                      />
                                    )}
                                  </SettingsField>
                                  <div className="grid gap-1 sm:grid-cols-2">
                                    <label className="flex min-h-11 items-center gap-3 text-sm">
                                      <Checkbox
                                        checked={model.supportsImages}
                                        onChange={event => changeModel({ supportsImages: event.target.checked })}
                                      />
                                      图片输入
                                    </label>
                                    <label className="flex min-h-11 items-center gap-3 text-sm">
                                      <Checkbox
                                        checked={model.supportsReasoning}
                                        onChange={event => changeModel({ supportsReasoning: event.target.checked })}
                                      />
                                      推理能力
                                    </label>
                                  </div>
                                  <p className="my-3 text-xs leading-6 text-muted">
                                    测试会发起两次可能计费的请求，仅发送诊断文本。
                                  </p>
                                  {!model.id && !connectionReason && (
                                    <p id={`${probeId}-help`} className="my-3 text-xs leading-6 text-muted">
                                      填写模型 ID 并保存，再测试模型。
                                    </p>
                                  )}
                                  <div className="flex flex-wrap gap-2">
                                    <Button
                                      type="button"
                                      disabled={diagnosticsDisabled || !model.id || !saved?.apiKeyConfigured}
                                      aria-describedby={
                                        connectionReason
                                          ? connectionReasonId
                                          : !model.id
                                            ? `${probeId}-help`
                                            : undefined
                                      }
                                      onClick={() => void testModel(connection.id, model.id)}
                                    >
                                      {busy === probeId ? '测试中…' : '测试模型（2 次请求）'}
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="danger"
                                      onClick={() => {
                                        void confirmAction(
                                          `将从“${connection.name}”移除模型“${model.name || model.id}”。`,
                                          {
                                            title: '移除模型？',
                                            confirmLabel: '移除模型',
                                            cancelLabel: '保留模型',
                                          },
                                        ).then(confirmed => {
                                          if (confirmed)
                                            connectionChange(connectionIndex, current => ({
                                              ...current,
                                              models: current.models.filter((_, index) => index !== modelIndex),
                                            }));
                                        });
                                      }}
                                    >
                                      移除模型
                                    </Button>
                                  </div>
                                  <p className="my-3 text-xs leading-6 text-muted" role="status">
                                    {probes[probeId] ?? '尚未验证当前模型配置'}
                                  </p>
                                </div>
                              </details>
                            );
                          })}
                          <Button
                            className="mt-4"
                            type="button"
                            disabled={connection.models.length >= 100}
                            onClick={() =>
                              connectionChange(connectionIndex, current => ({
                                ...current,
                                models: [...current.models, newConfiguredModel()],
                              }))
                            }
                          >
                            手动添加模型
                          </Button>
                        </div>
                      </section>
                    );
                  })}
                </div>
              </div>
            )}
            {form && section === 'AI 与助手' && aiTab === '网络搜索' && (
              <div className="settings-card">
                <h3 className="mt-0 mb-4 text-base font-semibold">Tavily</h3>
                <label className="my-3 flex min-h-11 items-center gap-3 text-sm text-foreground">
                  <Checkbox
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
                    <Select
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
                    </Select>
                  )}
                </SettingsField>
                <SettingsField label="最多结果数" error={errors['tavily.maxResults']}>
                  {props => (
                    <Input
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
            {form && section === 'AI 与助手' && aiTab === '运行诊断' && (
              <div className="settings-card">
                <h3 className="mt-0 mb-4 text-base font-semibold">Langfuse Cloud</h3>
                <p className="text-sm leading-7 text-muted">
                  诊断运行耗时、模型用量和工具状态。历史对话仍由知识库存储。
                </p>
                <label className="my-3 flex min-h-11 items-center gap-3 text-sm text-foreground">
                  <Checkbox
                    checked={form.langfuse.enabled}
                    onChange={e => update(v => ({ ...v, langfuse: { ...v.langfuse, enabled: e.target.checked } }))}
                  />
                  启用云端追踪
                </label>
                <SettingsField label="数据区域">
                  {props => (
                    <Select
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
                    </Select>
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
                  <Checkbox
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
                {diagnosticReason && (
                  <p id="diagnostic-action-help" className="my-3 break-words text-xs leading-6 text-muted">
                    {diagnosticReason}
                  </p>
                )}
                <Button
                  type="button"
                  disabled={
                    diagnosticsDisabled ||
                    !query.data?.langfuse.publicKeyConfigured ||
                    !query.data.langfuse.secretKeyConfigured
                  }
                  aria-describedby={diagnosticReason ? 'diagnostic-action-help' : undefined}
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
        {section === '连接与授权' && <DeviceSessionsSection />}
      </section>
      {importOpen ? (
        <ImportDialog
          open
          onClose={() => setImportOpen(false)}
          onImported={documents => {
            setImportOpen(false);
            setTransferNotice(`已导入 ${documents.length} 个页面`);
            void cache.invalidateQueries({ queryKey: ['document-tree'] });
          }}
        />
      ) : null}
      {exportOpen ? (
        <ExportDialog
          treeApi={documentApi}
          onClose={() => setExportOpen(false)}
          onExported={count => {
            setExportOpen(false);
            setTransferNotice(`已导出 ${count} 个页面`);
          }}
        />
      ) : null}
    </div>
  );
  return (
    <WorkspaceShell
      contentLayout="settings"
      documentTitle="设置与偏好"
      api={documentApi}
      onOpenDocument={id => navigate({ to: '/documents/$documentId', params: { documentId: id } })}
      editor={content}
    />
  );
}
