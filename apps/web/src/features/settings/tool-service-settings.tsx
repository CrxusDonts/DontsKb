import { BackendApiError } from '@dontskb/api-client';
import { Badge } from '@dontskb/ui/kit/badge';
import { Button } from '@dontskb/ui/kit/button';
import { Input } from '@dontskb/ui/kit/input';
import { Switch } from '@dontskb/ui/kit/switch';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { Eye, EyeOff, Globe, Network, TerminalSquare } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { SettingsGroup, SettingsRow } from './settings-layout';
import type {
  ToolServiceProvider,
  ToolServiceSettings,
  ToolServiceSettingsApi,
  ToolServiceSettingsMutation,
} from './tool-service-settings-api';

type Draft = {
  enabled: boolean;
  apiKey: string;
  templateId: string;
  endpointUrl: string;
  clearCredential: boolean;
  allowInternet: boolean;
};
type Conflict = 'read' | 'confirm' | null;

const PROVIDER_META: Record<
  ToolServiceProvider,
  {
    shortName: string;
    title: string;
    description?: string | undefined;
    switchLabel: string;
    switchDescription: string;
    keyLabel: string;
    keyPlaceholder?: string | undefined;
    keyConfiguredDescription: string;
    keyMissingDescription: string;
    clearLabel: string;
    undoClearLabel: string;
    saveLabel: string;
    confirmSaveLabel: string;
    retryLabel: string;
  }
> = {
  tavily: {
    shortName: 'Tavily',
    title: 'Tavily 网页搜索',
    description: '用于 Agent 联网搜索与网页提取，以及收集箱 AI 理解自动查看卡片链接',
    switchLabel: '启用 Tavily',
    switchDescription: '关闭后阻止后续新调用；在途调用与资源清理可能继续。',
    keyLabel: 'Tavily API Key',
    keyConfiguredDescription: '已配置。留空保留现有 Key；输入新值将替换。',
    keyMissingDescription: '尚未配置。首次保存需要 API Key。',
    clearLabel: '清除 Tavily Key',
    undoClearLabel: '撤销清除 Tavily Key',
    saveLabel: '保存 Tavily',
    confirmSaveLabel: '按最新版本保存 Tavily',
    retryLabel: '重试读取 Tavily',
  },
  e2b: {
    shortName: 'E2B',
    title: 'E2B 代码沙箱',
    switchLabel: '启用 E2B',
    switchDescription: '关闭后阻止后续新调用；在途调用与资源清理可能继续。',
    keyLabel: 'E2B API Key',
    keyConfiguredDescription: '已配置。留空保留现有 Key；输入新值将替换。',
    keyMissingDescription: '尚未配置。首次保存需要 API Key。',
    clearLabel: '清除 E2B Key',
    undoClearLabel: '撤销清除 E2B Key',
    saveLabel: '保存 E2B',
    confirmSaveLabel: '按最新版本保存 E2B',
    retryLabel: '重试读取 E2B',
  },
  outbound_proxy: {
    shortName: '出站代理',
    title: '出站代理',
    description:
      '用于后端通过 Cloudflare Worker 代理访问外部服务与网页（E2B 沙箱、Tavily、MCP、技能导入与网页快照；模型请求除外）',
    switchLabel: '启用出站代理',
    switchDescription: '开启后，除模型请求外的后端外部 HTTPS 请求将经由下方 Worker 代理转发。',
    keyLabel: '访问密钥',
    keyPlaceholder: '对应 Worker 的 PROXY_AUTH_TOKEN',
    keyConfiguredDescription: '已配置。留空保留现有密钥；输入新值将替换。',
    keyMissingDescription: '尚未配置。首次保存需要访问密钥。',
    clearLabel: '清除访问密钥',
    undoClearLabel: '撤销清除访问密钥',
    saveLabel: '保存代理配置',
    confirmSaveLabel: '按最新版本保存代理配置',
    retryLabel: '重试读取代理配置',
  },
};

function validateOutboundProxyEndpoint(raw: string): { valid: boolean; normalized: string | null } {
  const trimmed = raw.trim();
  if (!trimmed) return { valid: true, normalized: null };
  if (trimmed.length > 512 || /[\s\x00-\x1f\x7f]/.test(trimmed)) return { valid: false, normalized: null };
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (
      parsed.protocol !== 'https:' ||
      parsed.username ||
      parsed.password ||
      parsed.search ||
      parsed.hash ||
      !host.includes('.') ||
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.localhost') ||
      /^\d{1,3}(\.\d{1,3}){3}$/.test(host)
    ) {
      return { valid: false, normalized: null };
    }
    return { valid: true, normalized: trimmed.replace(/\/+$/, '') };
  } catch {
    return { valid: false, normalized: null };
  }
}

export function ToolServiceSettingsPanel(props: { api: ToolServiceSettingsApi; scope: string }) {
  return <ScopedToolServices key={props.scope} api={props.api} />;
}
function ScopedToolServices({ api }: { api: ToolServiceSettingsApi }) {
  return (
    <>
      <ToolServiceForm key="tavily" api={api} provider="tavily" />
      <ToolServiceForm key="e2b" api={api} provider="e2b" />
      <ToolServiceForm key="outbound_proxy" api={api} provider="outbound_proxy" />
    </>
  );
}
function ToolServiceForm({ api, provider }: { api: ToolServiceSettingsApi; provider: ToolServiceProvider }) {
  const meta = PROVIDER_META[provider];
  const id = useId();
  const [data, setData] = useState<ToolServiceSettings | null>(null);
  const [draft, setDraft] = useState<Draft>({
    enabled: false,
    apiKey: '',
    templateId: '',
    endpointUrl: '',
    clearCredential: false,
    allowInternet: false,
  });
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState<ToolServiceSettingsMutation | null>(null);
  const [conflict, setConflict] = useState<Conflict>(null);
  const [showKey, setShowKey] = useState(false);
  const mounted = useRef(false);
  const sequence = useRef(0);
  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();
    void read(false, controller.signal);
    return () => {
      mounted.current = false;
      sequence.current++;
      controller.abort();
    };
  }, [api, provider]);
  async function read(preserve: boolean, signal?: AbortSignal) {
    const current = ++sequence.current;
    setBusy(true);
    setError(null);
    try {
      const result = await api.get(provider, signal);
      if (!mounted.current || current !== sequence.current) return;
      setData(result);
      if (preserve) {
        setConflict('confirm');
        setNotice('已读取最新版本，未保存内容和 Key 已保留。请确认后保存。');
      } else {
        setDraft({
          enabled: result.enabled,
          apiKey: '',
          templateId: result.templateId ?? '',
          endpointUrl: result.endpointUrl ?? '',
          clearCredential: false,
          allowInternet: provider === 'e2b' ? !!result.allowInternet : false,
        });
      }
    } catch {
      if (mounted.current && current === sequence.current) setError('服务设置读取失败，请重试。');
    } finally {
      if (mounted.current && current === sequence.current) setBusy(false);
    }
  }
  function change(patch: Partial<Draft>) {
    setDraft(previous => ({ ...previous, ...patch }));
    setPending(null);
    setError(null);
    setNotice(null);
  }
  const key = draft.apiKey;
  const template = draft.templateId.trim();
  const parsedEndpoint = validateOutboundProxyEndpoint(draft.endpointUrl);
  const validKey = !key || (key.length <= 4096 && !/[\s\x00-\x1f\x7f]/.test(key));
  const credentialPresent = !!key || (!!data?.credentialConfigured && !draft.clearCredential);
  const templateValid = provider !== 'e2b' || !draft.enabled || /^[a-zA-Z0-9_-]{1,100}$/.test(template);
  const endpointValid =
    provider !== 'outbound_proxy' ||
    (draft.enabled ? parsedEndpoint.normalized !== null && parsedEndpoint.valid : parsedEndpoint.valid);
  const canSave =
    !!data?.credentialStorageReady &&
    validKey &&
    templateValid &&
    endpointValid &&
    (credentialPresent || (draft.clearCredential && !!data?.credentialConfigured)) &&
    (!draft.enabled || credentialPresent) &&
    !busy &&
    conflict !== 'read';
  async function save(retry?: ToolServiceSettingsMutation) {
    if (!data || busy || (!retry && !canSave)) return;
    const body = retry ??
      pending ?? {
        operationId: crypto.randomUUID(),
        baseRevision: data.revision,
        enabled: draft.enabled,
        apiKey: key || null,
        templateId: provider === 'e2b' ? template || null : null,
        clearCredential: draft.clearCredential,
        ...(provider === 'e2b' ? { allowInternet: draft.allowInternet } : {}),
        ...(provider === 'outbound_proxy' ? { endpointUrl: parsedEndpoint.normalized } : {}),
      };
    const current = ++sequence.current;
    setPending(body);
    setSaving(true);
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await api.put(provider, body);
      if (!mounted.current || current !== sequence.current) return;
      setData(result);
      setDraft({
        enabled: result.enabled,
        apiKey: '',
        templateId: result.templateId ?? '',
        endpointUrl: result.endpointUrl ?? '',
        clearCredential: false,
        allowInternet: provider === 'e2b' ? !!result.allowInternet : false,
      });
      setPending(null);
      setConflict(null);
      setNotice('已保存配置，未测试服务连通性。');
    } catch (failure) {
      if (!mounted.current || current !== sequence.current) return;
      if (
        failure instanceof BackendApiError &&
        failure.code !== 'operation_conflict' &&
        (failure.code === 'revision_conflict' || failure.status === 409)
      ) {
        setPending(null);
        setConflict('read');
        setError('设置已变化，未保存内容和 Key 已保留。请读取最新版本后确认保存。');
      } else if (
        failure instanceof BackendApiError &&
        failure.status >= 400 &&
        failure.status < 500 &&
        failure.code !== 'operation_conflict'
      ) {
        setPending(null);
        setError('设置未保存，请检查输入或稍后重试。');
      } else {
        setError('保存结果尚未确认。重试将发送同一操作；修改输入后会创建新操作。');
      }
    } finally {
      if (mounted.current && current === sequence.current) {
        setSaving(false);
        setBusy(false);
      }
    }
  }
  const ProviderIcon = provider === 'tavily' ? Globe : provider === 'e2b' ? TerminalSquare : Network;
  const serviceBadge = !data ? undefined : data.enabled && !data.available && data.credentialStorageReady ? (
    <Badge tone="warning">需检查配置</Badge>
  ) : data.enabled ? (
    <Badge tone="success">已启用</Badge>
  ) : data.credentialConfigured ? (
    <Badge tone="neutral">已配置 · 未启用</Badge>
  ) : (
    <Badge tone="neutral">未配置</Badge>
  );
  return (
    <SettingsGroup
      title={meta.title}
      description={meta.description}
      icon={<ProviderIcon size={15} />}
      badge={serviceBadge}
    >
      {!data ? (
        <SettingsRow label={busy ? '正在读取服务设置…' : '无法读取服务设置'}>
          {error && (
            <p role="alert" className="text-sm text-kb-warning">
              {error}
            </p>
          )}
          {!busy && (
            <Button size="sm" onClick={() => void read(false)}>
              {meta.retryLabel}
            </Button>
          )}
        </SettingsRow>
      ) : (
        <>
          <SettingsRow
            label={meta.switchLabel}
            description={meta.switchDescription}
            control={
              <Switch
                aria-label={meta.switchLabel}
                checked={draft.enabled}
                disabled={busy || !data.credentialStorageReady || draft.clearCredential}
                onCheckedChange={enabled => change({ enabled })}
              />
            }
          />
          {provider === 'outbound_proxy' && (
            <SettingsRow
              label="代理地址"
              htmlFor={`${id}-endpoint`}
              description="通过公开 HTTPS Worker 代理（如 https://proxy.ddonts.com）访问外部站点；不接受查询参数或凭据。"
            >
              <Input
                id={`${id}-endpoint`}
                type="url"
                autoCorrect="off"
                autoCapitalize="none"
                placeholder="https://proxy.ddonts.com"
                spellCheck={false}
                className="max-w-[380px]"
                value={draft.endpointUrl}
                disabled={busy || !data.credentialStorageReady}
                aria-invalid={!endpointValid}
                onChange={event => change({ endpointUrl: event.target.value })}
              />
              {!endpointValid && (
                <p role="alert" className="mt-2 text-xs text-kb-warning">
                  {draft.enabled && !draft.endpointUrl.trim()
                    ? '启用出站代理时必须填写 HTTPS 代理地址。'
                    : '请输入有效的公开 HTTPS 代理地址（例如 https://proxy.ddonts.com），不能包含凭据、查询参数或片段。'}
                </p>
              )}
            </SettingsRow>
          )}
          <SettingsRow
            label={meta.keyLabel}
            htmlFor={`${id}-key`}
            description={data.credentialConfigured ? meta.keyConfiguredDescription : meta.keyMissingDescription}
          >
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <div className="relative flex w-full max-w-[380px] items-center">
                <Input
                  id={`${id}-key`}
                  type={showKey ? 'text' : 'password'}
                  autoComplete="new-password"
                  autoCorrect="off"
                  autoCapitalize="none"
                  placeholder={meta.keyPlaceholder}
                  spellCheck={false}
                  className="pr-10"
                  value={draft.apiKey}
                  disabled={busy || !data.credentialStorageReady}
                  aria-invalid={!validKey}
                  onChange={event => change({ apiKey: event.target.value, clearCredential: false })}
                />
                <TooltipProvider>
                  <Tooltip content={showKey ? `隐藏${meta.keyLabel}` : `显示${meta.keyLabel}`}>
                    <button
                      type="button"
                      aria-pressed={showKey}
                      aria-label={showKey ? `隐藏${meta.keyLabel}` : `显示${meta.keyLabel}`}
                      disabled={busy || !data.credentialStorageReady}
                      onClick={() => setShowKey(current => !current)}
                      className="absolute right-1.5 inline-flex size-7 cursor-pointer items-center justify-center rounded-kb-menu-item border-0 bg-transparent text-kb-fg-muted transition-colors hover:bg-kb-hover hover:text-kb-fg focus-visible:ring-[3px] focus-visible:ring-kb-ring focus-visible:outline-hidden disabled:pointer-events-none disabled:opacity-50"
                    >
                      {showKey ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
                    </button>
                  </Tooltip>
                </TooltipProvider>
              </div>
              {data.credentialConfigured && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy || !data.credentialStorageReady}
                  onClick={() =>
                    change({
                      clearCredential: !draft.clearCredential,
                      apiKey: '',
                      enabled: false,
                      allowInternet: false,
                    })
                  }
                >
                  {draft.clearCredential ? meta.undoClearLabel : meta.clearLabel}
                </Button>
              )}
            </div>
            {!validKey && (
              <p className="mt-2 text-xs text-kb-warning">Key 不能包含空白或控制字符，且不能超过 4096 个字符。</p>
            )}
            {draft.clearCredential && (
              <p role="status" className="mt-2 text-xs text-kb-warning">
                保存后将清除凭据并关闭此服务。
              </p>
            )}
          </SettingsRow>
          {provider === 'e2b' && (
            <>
              <SettingsRow
                label="E2B 模板 ID"
                htmlFor={`${id}-template`}
                description="启用时必填，支持 1–100 位字母、数字、下划线或连字符。"
              >
                <Input
                  id={`${id}-template`}
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  className="max-w-[380px]"
                  value={draft.templateId}
                  disabled={busy || !data.credentialStorageReady}
                  aria-invalid={!templateValid}
                  onChange={event => change({ templateId: event.target.value })}
                />
              </SettingsRow>
              <SettingsRow
                label="允许沙箱访问公网"
                description="默认关闭（离线隔离）。开启后沙箱可访问公网以安装依赖或获取公开数据；仍禁止公网入站、不会传递 DontsKb 凭据或访问本机服务。仅对后续新创建的沙箱生效。"
                control={
                  <Switch
                    aria-label="允许沙箱访问公网"
                    checked={draft.allowInternet}
                    disabled={busy || !data.credentialStorageReady || draft.clearCredential || !draft.enabled}
                    onCheckedChange={allowInternet => change({ allowInternet })}
                  />
                }
              >
                {draft.enabled && draft.allowInternet && (
                  <p
                    role="status"
                    className="m-0 rounded-kb-card border border-solid border-kb-warning/30 bg-kb-warning-tint px-3.5 py-2.5 text-[12px] leading-relaxed text-kb-warning"
                  >
                    风险提示：已开启公网出网权限，沙箱内代码将可以访问公开互联网资源。请勿将高敏感私密文件交由不可信脚本联网外发。
                  </p>
                )}
              </SettingsRow>
            </>
          )}
          <SettingsRow
            label="配置状态"
            description={
              data.credentialConfigured
                ? provider === 'outbound_proxy'
                  ? '密钥已保存；保存配置不会测试代理连通性。'
                  : 'Key 已保存；保存配置不会测试服务连通性。'
                : provider === 'outbound_proxy'
                  ? '未配置访问密钥，默认关闭。'
                  : '未配置 Key，默认关闭。'
            }
            control={
              <div className="flex flex-wrap items-center gap-2">
                {pending && !busy && (
                  <Button size="sm" onClick={() => void save(pending)}>
                    重试同一保存
                  </Button>
                )}
                {conflict === 'read' && (
                  <Button size="sm" disabled={busy} onClick={() => void read(true)}>
                    读取最新版本
                  </Button>
                )}
                <Button size="sm" variant="primary" disabled={!canSave} onClick={() => void save()}>
                  {busy
                    ? saving
                      ? '正在保存…'
                      : '正在读取…'
                    : conflict === 'confirm'
                      ? meta.confirmSaveLabel
                      : meta.saveLabel}
                </Button>
              </div>
            }
          >
            {!data.credentialStorageReady && (
              <p role="status" className="mb-0 text-sm text-kb-warning">
                凭据存储配置未就绪，请联系部署管理员；当前无法保存。
              </p>
            )}
            {data.enabled && !data.available && data.credentialStorageReady && (
              <p role="status" className="mb-0 text-sm text-kb-warning">
                {provider === 'outbound_proxy'
                  ? '当前已保存配置不可用于技能请求代理；可检查代理地址与密钥，或联系部署管理员。'
                  : '当前已保存配置不可用于新调用；可重新保存 Key，或联系部署管理员。'}
              </p>
            )}
            {error && (
              <p role="alert" className="mb-0 text-sm text-kb-warning">
                {error}
              </p>
            )}
            {notice && (
              <p role="status" className="mb-0 text-sm text-kb-fg-muted">
                {notice}
              </p>
            )}
          </SettingsRow>
        </>
      )}
    </SettingsGroup>
  );
}
