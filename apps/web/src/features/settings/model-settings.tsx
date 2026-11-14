import { BackendApiError } from '@dontskb/api-client';
import { Button } from '@dontskb/ui/kit/button';
import { Input } from '@dontskb/ui/kit/input';
import { Switch } from '@dontskb/ui/kit/switch';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { getPlatform } from '../../platform/runtime';
import { isImeComposing } from '../../ui/ime';
import { useAccountId } from '../auth/account-scope';
import {
  createModelSettingsApi,
  type ModelSettingsApi,
  type ModelSettingsMutation,
  type ModelSettingsView,
} from './model-settings-api';
import { SettingsGroup, SettingsRow } from './settings-layout';

export function ModelSettingsSection() {
  const client = useBackendClient();
  const owner = useAccountId();
  const origin = getPlatform().apiOrigin;
  const api = useMemo(() => createModelSettingsApi(client), [client]);
  if (!owner) return <p role="status">正在读取账号…</p>;
  return <ModelSettingsPanel key={JSON.stringify([origin, owner])} scope={JSON.stringify([origin, owner])} api={api} />;
}

export function ModelSettingsPanel({ api, scope }: { api: ModelSettingsApi; scope: string }) {
  const cache = useQueryClient();
  const queryKey = ['model-settings', scope];
  const query = useQuery({ queryKey, queryFn: ({ signal }) => api.get(signal), retry: false, networkMode: 'always' });
  const [snapshot, setSnapshot] = useState<ModelSettingsView | null>(null);
  const [baseUrl, setBaseUrl] = useState('');
  const [modelName, setModelName] = useState('');
  const [key, setKey] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [reasoningSummary, setReasoningSummary] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'conflict' | 'unknown' | 'invalid' | null>(null);
  const [saved, setSaved] = useState(false);
  const [reloadFailed, setReloadFailed] = useState(false);
  const pending = useRef<ModelSettingsMutation | null>(null);
  const composing = useRef(false);
  const id = useId();
  const apply = (value: ModelSettingsView) => {
    setSnapshot(value);
    setBaseUrl(value.baseUrl);
    setModelName(value.modelName);
    setEnabled(value.enabled);
    setReasoningSummary(value.reasoningSummary ?? false);
    setKey('');
    pending.current = null;
    setError(null);
    setReloadFailed(false);
  };
  useEffect(() => {
    if (query.data && snapshot === null) apply(query.data);
  }, [query.data, snapshot]);
  useEffect(
    () => () => {
      pending.current = null;
    },
    [],
  );
  const edit = () => {
    pending.current = null;
    setError(null);
    setSaved(false);
  };
  const save = async () => {
    if (!snapshot || busy || composing.current) return;
    const input: ModelSettingsMutation = pending.current ?? {
      operationId: crypto.randomUUID(),
      baseRevision: snapshot.revision,
      baseUrl,
      modelName,
      enabled,
      reasoningSummary,
      apiKey: key === '' ? null : key,
    };
    pending.current = input;
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const result = await api.save(input);
      apply(result);
      cache.setQueryData(queryKey, result);
      await cache.invalidateQueries({ queryKey: ['personal-agent'] });
      setSaved(true);
    } catch (failure) {
      setError(
        failure instanceof BackendApiError && failure.code === 'revision_conflict'
          ? 'conflict'
          : failure instanceof BackendApiError && failure.status >= 400 && failure.status < 500
            ? 'invalid'
            : 'unknown',
      );
    } finally {
      setBusy(false);
    }
  };
  const reload = async () => {
    setBusy(true);
    setReloadFailed(false);
    try {
      const current = await query.refetch();
      if (!current.isSuccess || !current.data) {
        setReloadFailed(true);
        return;
      }
      if (current.data) {
        apply(current.data);
        setSaved(false);
      }
    } catch {
      setReloadFailed(true);
    } finally {
      setBusy(false);
    }
  };
  if (!snapshot)
    return (
      <div role="status">
        {query.isError ? (
          <>
            <p>无法读取模型配置，请重试。</p>
            <Button onClick={() => void query.refetch()}>重新加载</Button>
          </>
        ) : (
          '正在读取模型配置…'
        )}
      </div>
    );
  const needsKey = snapshot.source !== 'personal' || !snapshot.hasApiKey;
  return (
    <form
      aria-label="模型服务配置"
      className="min-w-0"
      onCompositionStartCapture={() => {
        composing.current = true;
      }}
      onCompositionEndCapture={() => {
        composing.current = false;
      }}
      onKeyDown={event => {
        if (event.key === 'Enter' && isImeComposing(event.nativeEvent)) event.preventDefault();
      }}
      onSubmit={event => {
        event.preventDefault();
        void save();
      }}
    >
      <SettingsGroup title="模型连接">
        <SettingsRow
          label="API 协议"
          description="固定使用 Responses API，支持兼容此协议的模型服务。"
          control={<span className="text-[13px] text-kb-fg-muted">Responses API</span>}
        />
        <SettingsRow
          label="启用个人模型"
          description="保存后新任务使用此配置；已受理的任务保留原版本。"
          control={
            <Switch
              aria-label="启用个人模型"
              checked={enabled}
              disabled={busy}
              onCheckedChange={value => {
                edit();
                setEnabled(value);
              }}
            />
          }
        />
        <SettingsRow
          label="显示推理摘要"
          description="仅在模型支持时开启，使用提供方返回的实时摘要；不支持时会报错，不会自动重发请求。"
          control={
            <Switch
              aria-label="显示推理摘要"
              checked={reasoningSummary}
              disabled={busy}
              onCheckedChange={value => {
                edit();
                setReasoningSummary(value);
              }}
            />
          }
        />
        <SettingsRow label="API 基础地址" htmlFor={`${id}-url`} description="填写基础地址，不包含末尾的 /responses。">
          <Input
            id={`${id}-url`}
            type="url"
            required
            autoComplete="off"
            placeholder="https://api.openai.com/v1"
            maxLength={2048}
            value={baseUrl}
            disabled={busy}
            onChange={event => {
              edit();
              setBaseUrl(event.target.value);
            }}
          />
        </SettingsRow>
        <SettingsRow label="模型名称" htmlFor={`${id}-model`} description="填写提供方使用的模型标识。">
          <Input
            id={`${id}-model`}
            required
            autoComplete="off"
            maxLength={200}
            value={modelName}
            disabled={busy}
            onChange={event => {
              edit();
              setModelName(event.target.value);
            }}
          />
        </SettingsRow>
        <SettingsRow
          label="API Key"
          htmlFor={`${id}-key`}
          description={needsKey ? '保存个人配置需要填写自己的 Key。' : 'Key 已安全保存，不会回显；留空会保留原 Key。'}
        >
          <Input
            id={`${id}-key`}
            type="password"
            required={needsKey}
            autoComplete="new-password"
            spellCheck={false}
            maxLength={4096}
            placeholder={needsKey ? '请输入 API Key' : '留空保留已保存的 Key'}
            value={key}
            disabled={busy}
            onChange={event => {
              edit();
              setKey(event.target.value);
            }}
          />
        </SettingsRow>
      </SettingsGroup>
      <p className="text-xs text-kb-fg-muted">
        {snapshot.source === 'deployment'
          ? '当前使用服务端默认模型。保存后会使用你的个人配置。'
          : `个人配置 · 第 ${snapshot.revision} 版`}{' '}
        Key 仅在服务端加密保存。
      </p>
      {!snapshot.credentialStorageReady && (
        <p role="alert" className="text-sm text-kb-warning">
          服务端密钥存储尚未就绪，暂时无法保存。请联系管理员完成配置。
        </p>
      )}
      {error && (
        <div role="alert" className="my-3 text-sm text-kb-warning">
          {error === 'conflict'
            ? '其他设备已修改配置。当前输入已保留；重新加载会替换当前输入。'
            : error === 'invalid'
              ? '配置未保存，请检查地址、模型名称和 Key。'
              : '暂时无法确认保存结果。请重试，会沿用同一操作核实。'}
          {reloadFailed && <p className="mb-0">重新加载失败，当前输入仍保留。恢复网络后可重试。</p>}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="submit"
          variant="primary"
          disabled={busy || !snapshot.credentialStorageReady || error === 'conflict'}
        >
          {busy ? '正在保存…' : error === 'unknown' ? '重试保存' : '保存配置'}
        </Button>
        {error === 'conflict' && (
          <Button type="button" disabled={busy} onClick={() => void reload()}>
            重新加载当前配置
          </Button>
        )}
        {saved && (
          <span role="status" className="text-xs text-kb-success">
            已保存，新的任务将使用此配置。
          </span>
        )}
      </div>
    </form>
  );
}
