import { BackendApiError } from '@dontskb/api-client';
import { Button } from '@dontskb/ui/kit/button';
import { Input } from '@dontskb/ui/kit/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import { Switch } from '@dontskb/ui/kit/switch';
import { useState } from 'react';
import { clearModelIntent, listModelIntents, writeModelIntent } from './model-intent-storage';
import type { AgentModelProvider, AgentModelProviderMutation, ModelProfilesApi } from './model-profiles-api';
import { SettingsGroup, SettingsRow } from './settings-layout';

export type ProviderIntent = {
  provider: AgentModelProvider | null;
  body: Omit<AgentModelProviderMutation, 'apiKey'>;
  requiresKey: boolean;
};
const intentKey = (scope: string) => `dontskb:model-provider-save:v1:${scope}`;
export function readProviderIntents(scope: string): ProviderIntent[] {
  return listModelIntents(intentKey(scope)).filter((value): value is ProviderIntent => {
    if (!value || typeof value !== 'object') return false;
    const intent = value as ProviderIntent;
    return (
      !!intent.body &&
      typeof intent.body.operationId === 'string' &&
      typeof intent.body.name === 'string' &&
      typeof intent.body.baseUrl === 'string' &&
      (intent.body.apiStyle === 'responses' || intent.body.apiStyle === 'gemini') &&
      !('apiKey' in intent.body) &&
      typeof intent.requiresKey === 'boolean'
    );
  });
}
const GEMINI_URL = 'https://generativelanguage.googleapis.com';

function isOfficialOpenAiUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
    return parsed.protocol === 'https:' && host === 'api.openai.com' && (parsed.port === '' || parsed.port === '443');
  } catch {
    return false;
  }
}

function supportsOutboundProxy(apiStyle: 'responses' | 'gemini', baseUrl: string): boolean {
  return apiStyle === 'gemini' || (apiStyle === 'responses' && isOfficialOpenAiUrl(baseUrl));
}

export function ModelProviderEditor({
  api,
  provider,
  onClose,
  onSaved,
  scope,
  recovery,
}: {
  api: ModelProfilesApi;
  provider: AgentModelProvider | null;
  onClose: () => void;
  onSaved: () => void;
  scope: string;
  recovery?: ProviderIntent | null;
}) {
  const [name, setName] = useState(recovery?.body.name ?? provider?.name ?? '');
  const [apiStyle, setApiStyle] = useState<'responses' | 'gemini'>(
    recovery?.body.apiStyle ?? provider?.apiStyle ?? 'responses',
  );
  const [baseUrl, setBaseUrl] = useState(recovery?.body.baseUrl ?? provider?.baseUrl ?? '');
  const [apiKey, setApiKey] = useState('');
  const [useProxy, setUseProxy] = useState(recovery?.body.useProxy ?? provider?.useProxy ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(recovery ? '保存未确认，请重新输入原密钥并重试。' : '');
  const [pending, setPending] = useState<AgentModelProviderMutation | null>(
    recovery ? { ...recovery.body, apiKey: null } : null,
  );
  const canUseProxy = supportsOutboundProxy(apiStyle, baseUrl);
  const needsKey =
    !!recovery?.requiresKey || !provider?.hasApiKey || provider.baseUrl !== baseUrl || provider.apiStyle !== apiStyle;
  async function save() {
    if (busy) return;
    if (apiStyle === 'gemini' && /\/v1(?:beta)?(?:\/models)?\/?$/.test(new URL(baseUrl).pathname)) {
      setError('Gemini 基础地址不要包含 /v1、/v1beta 或 /v1beta/models。');
      return;
    }
    const body = pending
      ? { ...pending, apiKey: recovery?.requiresKey ? apiKey : (pending.apiKey ?? null) }
      : {
          operationId: crypto.randomUUID(),
          baseRevision: provider?.revision ?? 0,
          name,
          apiStyle,
          baseUrl,
          apiKey: apiKey || null,
          useProxy: canUseProxy && useProxy,
        };
    try {
      const { apiKey: secret, ...safeBody } = body;
      writeModelIntent(intentKey(scope), body.operationId, { provider, body: safeBody, requiresKey: !!secret });
    } catch {
      setError('无法保存恢复信息，请检查浏览器存储。');
      return;
    }
    setPending(body);
    setBusy(true);
    setError('');
    try {
      if (provider) await api.updateProvider(provider.id, body);
      else await api.createProvider(body);
      clearModelIntent(intentKey(scope), body.operationId);
      onSaved();
    } catch (failure) {
      if (
        failure instanceof BackendApiError &&
        failure.status >= 400 &&
        failure.status < 500 &&
        failure.code !== 'operation_conflict'
      ) {
        clearModelIntent(intentKey(scope), body.operationId);
        setPending(null);
        setError('保存失败，请检查输入或重新读取服务商。');
      } else setError('保存未确认，请重试；重试沿用同一操作。');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      aria-label={provider ? '编辑服务商' : '添加服务商'}
      onSubmit={event => {
        event.preventDefault();
        void save();
      }}
    >
      <div className="mb-4 flex items-center gap-3">
        <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
          返回
        </Button>
        <h2 className="m-0 font-kb-ui text-[18px] font-semibold text-kb-ink">
          {provider ? '编辑服务商' : '添加服务商'}
        </h2>
      </div>
      <SettingsGroup title="服务商连接">
        <SettingsRow label="名称" htmlFor="provider-name">
          <Input
            id="provider-name"
            required
            maxLength={80}
            value={name}
            disabled={busy || !!pending}
            onChange={e => setName(e.target.value)}
          />
        </SettingsRow>
        <SettingsRow label="响应协议" htmlFor="provider-style">
          <Select
            value={apiStyle}
            disabled={busy || !!pending}
            onValueChange={value => {
              const style = value as 'responses' | 'gemini';
              const nextUrl = !baseUrl || baseUrl === GEMINI_URL ? (style === 'gemini' ? GEMINI_URL : '') : baseUrl;
              setApiStyle(style);
              if (nextUrl !== baseUrl) setBaseUrl(nextUrl);
              if (!supportsOutboundProxy(style, nextUrl)) setUseProxy(false);
            }}
          >
            <SelectTrigger id="provider-style" aria-label="响应协议" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="responses">Responses</SelectItem>
              <SelectItem value="gemini">Gemini</SelectItem>
            </SelectContent>
          </Select>
        </SettingsRow>
        <SettingsRow
          label="API 基础地址"
          htmlFor="provider-url"
          description="填写 API 基础地址。Gemini 默认使用 Google API 原生入口。"
        >
          <Input
            id="provider-url"
            placeholder={apiStyle === 'gemini' ? GEMINI_URL : 'https://api.example.com/v1'}
            type="url"
            required
            maxLength={2048}
            value={baseUrl}
            disabled={busy || !!pending}
            onChange={e => {
              const nextUrl = e.target.value;
              setBaseUrl(nextUrl);
              if (!supportsOutboundProxy(apiStyle, nextUrl)) setUseProxy(false);
            }}
          />
        </SettingsRow>
        <SettingsRow
          label="API Key"
          htmlFor="provider-key"
          description={needsKey ? '请填写密钥；修改地址或协议时需要新密钥。' : '留空保留现有密钥。'}
        >
          <Input
            id="provider-key"
            type="password"
            autoComplete="new-password"
            required={needsKey}
            maxLength={4096}
            value={apiKey}
            disabled={busy || (!!pending && !recovery?.requiresKey)}
            onChange={e => setApiKey(e.target.value)}
          />
        </SettingsRow>
        {canUseProxy && (
          <SettingsRow
            label="使用出站代理"
            description="开启后，模型密钥和对话内容会发送给自托管代理。"
            control={
              <Switch
                aria-label="使用出站代理"
                checked={useProxy}
                disabled={busy || !!pending}
                onCheckedChange={setUseProxy}
              />
            }
          />
        )}
      </SettingsGroup>
      {error && (
        <p role="alert" className="text-sm text-kb-warning">
          {error}
        </p>
      )}
      <Button
        busy={busy}
        aria-label={busy ? '正在保存…' : undefined}
        type="submit"
        variant="primary"
        disabled={busy || (!!recovery?.requiresKey && !apiKey)}
      >
        {pending ? '核实并重试' : '保存服务商'}
      </Button>
    </form>
  );
}
