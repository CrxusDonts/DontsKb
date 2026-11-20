import { BackendApiError } from '@dontskb/api-client';
import { Button } from '@dontskb/ui/kit/button';
import { Input } from '@dontskb/ui/kit/input';
import { Switch } from '@dontskb/ui/kit/switch';
import { useEffect, useId, useRef, useState } from 'react';
import { SettingsGroup, SettingsRow } from './settings-layout';
import type {
  ToolServiceProvider,
  ToolServiceSettings,
  ToolServiceSettingsApi,
  ToolServiceSettingsMutation,
} from './tool-service-settings-api';

type Draft = { enabled: boolean; apiKey: string; templateId: string; clearCredential: boolean; allowInternet: boolean };
type Conflict = 'read' | 'confirm' | null;
export function ToolServiceSettingsPanel(props: { api: ToolServiceSettingsApi; scope: string }) {
  return <ScopedToolServices key={props.scope} api={props.api} />;
}
function ScopedToolServices({ api }: { api: ToolServiceSettingsApi }) {
  return (
    <>
      <ToolServiceForm key="tavily" api={api} provider="tavily" />
      <ToolServiceForm key="e2b" api={api} provider="e2b" />
    </>
  );
}
function ToolServiceForm({ api, provider }: { api: ToolServiceSettingsApi; provider: ToolServiceProvider }) {
  const name = provider === 'tavily' ? 'Tavily' : 'E2B';
  const id = useId();
  const [data, setData] = useState<ToolServiceSettings | null>(null);
  const [draft, setDraft] = useState<Draft>({
    enabled: false,
    apiKey: '',
    templateId: '',
    clearCredential: false,
    allowInternet: false,
  });
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState<ToolServiceSettingsMutation | null>(null);
  const [conflict, setConflict] = useState<Conflict>(null);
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
  const validKey = !key || (key.length <= 4096 && !/[\s\x00-\x1f\x7f]/.test(key));
  const credentialPresent = !!key || (!!data?.credentialConfigured && !draft.clearCredential);
  const templateValid = provider !== 'e2b' || !draft.enabled || /^[a-zA-Z0-9_-]{1,100}$/.test(template);
  const canSave =
    !!data?.credentialStorageReady &&
    validKey &&
    templateValid &&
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
  return (
    <SettingsGroup title={provider === 'tavily' ? 'Tavily 网页搜索' : 'E2B 代码沙箱'}>
      {!data ? (
        <SettingsRow label={busy ? '正在读取服务设置…' : '无法读取服务设置'}>
          {error && (
            <p role="alert" className="text-sm text-kb-warning">
              {error}
            </p>
          )}
          {!busy && (
            <Button size="sm" onClick={() => void read(false)}>
              重试读取 {name}
            </Button>
          )}
        </SettingsRow>
      ) : (
        <>
          <SettingsRow
            label={`启用 ${name}`}
            description="关闭后阻止后续新调用；在途调用与资源清理可能继续。"
            control={
              <Switch
                aria-label={`启用 ${name}`}
                checked={draft.enabled}
                disabled={busy || !data.credentialStorageReady || draft.clearCredential}
                onCheckedChange={enabled => change({ enabled })}
              />
            }
          />
          <SettingsRow
            label={`${name} API Key`}
            htmlFor={`${id}-key`}
            description={
              data.credentialConfigured
                ? '已配置。留空保留现有 Key；输入新值将替换。'
                : '尚未配置。首次保存需要 API Key。'
            }
          >
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Input
                id={`${id}-key`}
                type="password"
                autoComplete="new-password"
                spellCheck={false}
                className="max-w-[360px]"
                value={draft.apiKey}
                disabled={busy || !data.credentialStorageReady}
                aria-invalid={!validKey}
                onChange={event => change({ apiKey: event.target.value, clearCredential: false })}
              />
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
                  {draft.clearCredential ? `撤销清除 ${name} Key` : `清除 ${name} Key`}
                </Button>
              )}
            </div>
            {!validKey && (
              <p className="mt-2 text-xs text-kb-warning">Key 不能包含空白或控制字符，且不能超过 4096 个字符。</p>
            )}
            {draft.clearCredential && (
              <p role="status" className="mt-2 text-xs text-kb-warning">
                保存后将清除 Key 并关闭此服务。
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
                  className="max-w-[360px]"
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
                    className="m-0 rounded-kb-control bg-kb-warning-tint px-3 py-2 text-xs text-kb-warning"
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
              data.credentialConfigured ? 'Key 已保存；保存配置不会测试服务连通性。' : '未配置 Key，默认关闭。'
            }
          >
            {!data.credentialStorageReady && (
              <p role="status" className="mb-3 text-sm text-kb-warning">
                凭据存储配置未就绪，请联系部署管理员；当前无法保存。
              </p>
            )}
            {data.enabled && !data.available && data.credentialStorageReady && (
              <p role="status" className="mb-3 text-sm text-kb-warning">
                当前已保存配置不可用于新调用；可重新保存 Key，或联系部署管理员。
              </p>
            )}
            {error && (
              <p role="alert" className="mb-3 text-sm text-kb-warning">
                {error}
              </p>
            )}
            {notice && (
              <p role="status" className="mb-3 text-sm text-kb-fg-muted">
                {notice}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="primary" disabled={!canSave} onClick={() => void save()}>
                {busy
                  ? saving
                    ? '正在保存…'
                    : '正在读取…'
                  : conflict === 'confirm'
                    ? `按最新版本保存 ${name}`
                    : `保存 ${name}`}
              </Button>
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
            </div>
          </SettingsRow>
        </>
      )}
    </SettingsGroup>
  );
}
