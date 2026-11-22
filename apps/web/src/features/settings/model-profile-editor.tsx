import { BackendApiError } from '@dontskb/api-client';
import { Button } from '@dontskb/ui/kit/button';
import { Input } from '@dontskb/ui/kit/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import { Switch } from '@dontskb/ui/kit/switch';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { useBlocker } from '@tanstack/react-router';
import { ArrowLeft, ChevronRight, Eye, EyeOff } from 'lucide-react';
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { confirmAction } from '../../ui/confirm-action';
import { isImeComposing } from '../../ui/ime';
import { clearModelIntent, writeModelIntent } from './model-intent-storage';
import { type ProfileSaveIntent, profileIntentKey, readProfileIntents } from './model-profile-intent';
import type { ModelProfile, ModelProfileMutation, ModelProfilesApi } from './model-profiles-api';
import { SettingsGroup, SettingsRow } from './settings-layout';

export function ModelProfileEditor({
  api,
  profile: initialProfile,
  onClose,
  onSaved,
  scope,
  recoveryIntent,
}: {
  api: ModelProfilesApi;
  profile: ModelProfile | null;
  onClose: () => void;
  onSaved: () => void;
  scope: string;
  recoveryIntent?: ProfileSaveIntent | null;
}) {
  const [profile, setProfile] = useState(initialProfile);
  const [reloadFailed, setReloadFailed] = useState(false);
  const currentScope = useRef({ value: scope, generation: 0 });
  if (currentScope.current.value !== scope) {
    currentScope.current = { value: scope, generation: currentScope.current.generation + 1 };
  }
  const [recovered] = useState(() => {
    const value =
      recoveryIntent ?? readProfileIntents(scope).find(item => (item.profile?.id ?? null) === (profile?.id ?? null));
    return value && (value.profile?.id ?? null) === (profile?.id ?? null) ? value : null;
  });
  const savedBody = recovered?.body;
  const [name, setName] = useState(savedBody?.name ?? profile?.name ?? '');
  const [baseUrl, setBaseUrl] = useState(savedBody?.baseUrl ?? profile?.baseUrl ?? '');
  const [modelName, setModelName] = useState(savedBody?.modelName ?? profile?.modelName ?? '');
  const [key, setKey] = useState('');
  const [enabled, setEnabled] = useState(savedBody?.enabled ?? profile?.enabled ?? true);
  const [summary, setSummary] = useState(savedBody?.reasoningSummary ?? profile?.reasoningSummary ?? false);
  const [effort, setEffort] = useState(savedBody?.reasoningEffort ?? profile?.options.reasoningEffort ?? '');
  const [supportedEfforts, setSupportedEfforts] = useState(
    savedBody?.supportedEfforts?.join(',') ?? profile?.supportedEfforts.join(',') ?? '',
  );
  const [vision, setVision] = useState(
    (savedBody?.supportsVision ?? profile?.supportsVision) === true
      ? 'supported'
      : (savedBody?.supportsVision ?? profile?.supportsVision) === false
        ? 'unsupported'
        : 'unknown',
  );
  const [maxTokens, setMaxTokens] = useState(savedBody?.maxOutputTokens ?? profile?.options.maxOutputTokens ?? 16384);
  const [timeout, setTimeout] = useState(
    savedBody?.requestTimeoutSeconds ?? profile?.options.requestTimeoutSeconds ?? 180,
  );
  const [busy, setBusy] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [error, setError] = useState<'unknown' | 'conflict' | 'invalid' | 'storage' | null>(
    recovered ? 'unknown' : null,
  );
  const pending = useRef<ModelProfileMutation | null>(savedBody ? { ...savedBody, apiKey: null } : null);
  const composing = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const id = useId();
  const dirty =
    name !== (profile?.name ?? '') ||
    baseUrl !== (profile?.baseUrl ?? '') ||
    modelName !== (profile?.modelName ?? '') ||
    !!key ||
    enabled !== (profile?.enabled ?? true) ||
    summary !== (profile?.reasoningSummary ?? false) ||
    effort !== (profile?.options.reasoningEffort ?? '') ||
    maxTokens !== (profile?.options.maxOutputTokens ?? 16384) ||
    timeout !== (profile?.options.requestTimeoutSeconds ?? 180) ||
    supportedEfforts !== (profile?.supportedEfforts.join(',') ?? '') ||
    vision !==
      (profile?.supportsVision === true ? 'supported' : profile?.supportsVision === false ? 'unsupported' : 'unknown');
  useBlocker({
    disabled: !dirty && error !== 'unknown' && !busy,
    enableBeforeUnload: dirty || error === 'unknown' || busy,
    shouldBlockFn: async () => {
      if (busy) return true;
      if (error === 'unknown') {
        return !(await confirmAction('操作尚未确认，离开后可恢复并重新输入 Key。', {
          title: '未确认的模型保存',
          confirmLabel: '仍然离开',
          cancelLabel: '继续等待',
        }));
      }
      if (!dirty) return false;
      return !(await confirmAction('离开后将放弃未保存的模型配置改动。', {
        title: '放弃未保存的模型配置？',
        confirmLabel: '放弃',
        cancelLabel: '继续编辑',
      }));
    },
  });
  function edit() {
    if (error === 'conflict') return;
    if (error !== 'unknown') pending.current = null;
    setError(null);
  }
  async function save() {
    if (busy || composing.current || error === 'conflict') return;
    const input = pending.current
      ? { ...pending.current, apiKey: recovered?.requiresKey ? key : (pending.current.apiKey ?? null) }
      : {
          operationId: crypto.randomUUID(),
          baseRevision: profile?.revision ?? 0,
          name,
          baseUrl,
          modelName,
          apiKey: key || null,
          enabled,
          reasoningSummary: summary,
          reasoningEffort: effort || null,
          maxOutputTokens: maxTokens,
          requestTimeoutSeconds: timeout,
          supportedEfforts: [
            ...new Set(
              supportedEfforts
                .split(',')
                .map(value => value.trim())
                .filter(Boolean),
            ),
          ],
          supportsVision: vision === 'unknown' ? null : vision === 'supported',
        };
    if (recovered?.requiresKey && !input.apiKey) return;
    const { apiKey, ...safeBody } = input;
    try {
      if (!recovered && readProfileIntents(scope).some(item => item.body.operationId !== input.operationId)) {
        setError('storage');
        return;
      }
      writeModelIntent(profileIntentKey(scope), input.operationId, { profile, body: safeBody, requiresKey: !!apiKey });
    } catch {
      setError('storage');
      return;
    }
    pending.current = input;
    setBusy(true);
    setError(null);
    try {
      if (profile) await api.update(profile.id, input);
      else await api.create(input);
      if (!mounted.current) return;
      clearModelIntent(profileIntentKey(scope), input.operationId);
      pending.current = null;
      setKey('');
      onSaved();
    } catch (failure) {
      if (!mounted.current) return;
      if (
        failure instanceof BackendApiError &&
        failure.status >= 400 &&
        failure.status < 500 &&
        failure.code !== 'operation_conflict'
      ) {
        clearModelIntent(profileIntentKey(scope), input.operationId);
        pending.current = null;
      }
      setError(
        failure instanceof BackendApiError && failure.code === 'revision_conflict'
          ? 'conflict'
          : failure instanceof BackendApiError && failure.code === 'operation_conflict'
            ? 'unknown'
            : failure instanceof BackendApiError && failure.status >= 400 && failure.status < 500
              ? 'invalid'
              : 'unknown',
      );
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  async function reload() {
    if (!profile || busy || error !== 'conflict') return;
    const requestedGeneration = currentScope.current.generation;
    setBusy(true);
    setReloadFailed(false);
    try {
      let cursor: string | undefined;
      let revision: number | undefined;
      let current: ModelProfile | undefined;
      do {
        const page = await api.list(cursor);
        if (!mounted.current || currentScope.current.generation !== requestedGeneration) return;
        if (revision !== undefined && revision !== page.revision) throw new Error('catalog changed');
        revision = page.revision;
        current = page.items.find(item => item.id === profile.id);
        cursor = page.nextCursor ?? undefined;
      } while (!current && cursor);
      if (!current || current.archived) throw new Error('profile unavailable');
      setProfile(current);
      setName(current.name);
      setBaseUrl(current.baseUrl);
      setModelName(current.modelName);
      setKey('');
      setEnabled(current.enabled);
      setSummary(current.reasoningSummary ?? false);
      setEffort(current.options.reasoningEffort ?? '');
      setSupportedEfforts(current.supportedEfforts.join(','));
      setVision(
        current.supportsVision === true ? 'supported' : current.supportsVision === false ? 'unsupported' : 'unknown',
      );
      setMaxTokens(current.options.maxOutputTokens);
      setTimeout(current.options.requestTimeoutSeconds);
      pending.current = null;
      setError(null);
    } catch {
      if (mounted.current && currentScope.current.generation === requestedGeneration) setReloadFailed(true);
    } finally {
      if (mounted.current && currentScope.current.generation === requestedGeneration) setBusy(false);
    }
  }
  const inputDisabled = busy || error === 'unknown';
  const selectComposing = useRef(false);
  const guardSelectComposition = (event: KeyboardEvent) => {
    if ((selectComposing.current || isImeComposing(event)) && ['Enter', 'Escape'].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  return (
    <TooltipProvider>
      <form
        aria-label={profile ? '编辑模型' : '添加模型'}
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
        <div className="mb-4 flex items-center gap-3">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              if (error === 'unknown' || !dirty) {
                onClose();
                return;
              }
              void confirmAction('离开后将放弃未保存的模型配置改动。', {
                title: '放弃未保存的模型配置？',
                confirmLabel: '放弃',
                cancelLabel: '继续编辑',
              }).then(confirmed => {
                if (confirmed) onClose();
              });
            }}
            disabled={busy}
          >
            <ArrowLeft size={15} aria-hidden="true" />
            返回
          </Button>
          <h2 className="m-0 text-lg font-semibold">{profile ? '编辑模型' : '添加模型'}</h2>
        </div>
        <SettingsGroup title="模型连接">
          <SettingsRow label="名称" htmlFor={`${id}-name`}>
            <Input
              id={`${id}-name`}
              required
              maxLength={80}
              value={name}
              disabled={inputDisabled}
              onChange={e => {
                edit();
                setName(e.target.value);
              }}
            />
          </SettingsRow>
          <SettingsRow label="API 基础地址" htmlFor={`${id}-url`} description="填写基础地址，不包含末尾的 /responses。">
            <Input
              id={`${id}-url`}
              type="url"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              required
              maxLength={2048}
              value={baseUrl}
              disabled={inputDisabled}
              onChange={e => {
                edit();
                setBaseUrl(e.target.value);
              }}
            />
          </SettingsRow>
          <SettingsRow label="模型标识" htmlFor={`${id}-model`}>
            <Input
              id={`${id}-model`}
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              required
              maxLength={200}
              value={modelName}
              disabled={inputDisabled}
              onChange={e => {
                edit();
                setModelName(e.target.value);
              }}
            />
          </SettingsRow>
          <SettingsRow
            label="API Key"
            htmlFor={`${id}-key`}
            description={
              recovered?.requiresKey
                ? '请重新输入原操作使用的 Key，不会保存在本机。'
                : profile?.hasApiKey
                  ? '留空保留此配置的 Key。'
                  : '请填写此配置自己的 Key。'
            }
          >
            <div className="relative flex max-w-[420px] items-center">
              <Input
                id={`${id}-key`}
                type={showKey ? 'text' : 'password'}
                autoComplete="new-password"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                className="pr-10"
                required={!!recovered?.requiresKey || !profile?.hasApiKey}
                maxLength={4096}
                value={key}
                disabled={busy || (inputDisabled && !recovered?.requiresKey)}
                onChange={e => {
                  if (!recovered) edit();
                  setKey(e.target.value);
                }}
              />
              <Tooltip content={showKey ? '隐藏 API Key' : '显示 API Key'}>
                <button
                  type="button"
                  aria-pressed={showKey}
                  aria-label={showKey ? '隐藏 API Key' : '显示 API Key'}
                  disabled={busy || (inputDisabled && !recovered?.requiresKey)}
                  onClick={() => setShowKey(current => !current)}
                  className="absolute right-1.5 inline-flex size-7 cursor-pointer items-center justify-center rounded-kb-menu-item border-0 bg-transparent text-kb-fg-muted transition-colors hover:bg-kb-hover hover:text-kb-fg focus-visible:ring-[3px] focus-visible:ring-kb-ring focus-visible:outline-hidden disabled:pointer-events-none disabled:opacity-50"
                >
                  {showKey ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
                </button>
              </Tooltip>
            </div>
          </SettingsRow>
          <SettingsRow
            label="API 协议"
            control={
              <code className="rounded-kb-menu-item border border-solid border-kb-line bg-kb-sidebar px-2 py-0.5 font-kb-mono text-[11.5px] text-kb-fg">
                Responses API
              </code>
            }
          />
        </SettingsGroup>
        <details className="group mb-4 rounded-kb-surface border border-solid border-kb-line bg-kb-surface p-3.5">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[13px] font-medium text-kb-fg select-none [&::-webkit-details-marker]:hidden">
            <ChevronRight
              size={15}
              aria-hidden="true"
              className="text-kb-fg-muted transition-transform group-open:rotate-90"
            />
            高级设置
          </summary>
          <div className="mt-3">
            <SettingsGroup className="mb-0">
              <SettingsRow
                label="允许新任务"
                control={
                  <Switch
                    aria-label="允许新任务"
                    checked={enabled}
                    disabled={inputDisabled}
                    onCheckedChange={value => {
                      edit();
                      setEnabled(value);
                    }}
                  />
                }
              />
              <SettingsRow
                label="显示推理摘要"
                control={
                  <Switch
                    aria-label="显示推理摘要"
                    checked={summary}
                    disabled={inputDisabled}
                    onCheckedChange={value => {
                      edit();
                      setSummary(value);
                    }}
                  />
                }
              />
              <SettingsRow
                label="已支持的推理强度"
                htmlFor={`${id}-supported`}
                description="由你依据提供方能力声明，多个值用逗号分隔。"
              >
                <Input
                  id={`${id}-supported`}
                  value={supportedEfforts}
                  disabled={inputDisabled}
                  onChange={e => {
                    edit();
                    setSupportedEfforts(e.target.value);
                  }}
                />
              </SettingsRow>
              <SettingsRow label="图片输入能力" htmlFor={`${id}-vision`} description="未声明时带图请求会等待确认能力。">
                <Select
                  value={vision}
                  disabled={inputDisabled}
                  onValueChange={value => {
                    edit();
                    setVision(value);
                  }}
                >
                  <SelectTrigger
                    id={`${id}-vision`}
                    className="w-full max-w-[240px]"
                    onCompositionStart={() => {
                      selectComposing.current = true;
                    }}
                    onCompositionEnd={() => {
                      selectComposing.current = false;
                    }}
                    onKeyDownCapture={guardSelectComposition}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent
                    onCompositionStart={() => {
                      selectComposing.current = true;
                    }}
                    onCompositionEnd={() => {
                      selectComposing.current = false;
                    }}
                    onKeyDownCapture={guardSelectComposition}
                    onEscapeKeyDown={event => {
                      if (selectComposing.current || isImeComposing(event)) event.preventDefault();
                    }}
                  >
                    <SelectItem value="unknown">未知</SelectItem>
                    <SelectItem value="supported">支持</SelectItem>
                    <SelectItem value="unsupported">不支持</SelectItem>
                  </SelectContent>
                </Select>
              </SettingsRow>
              <SettingsRow label="推理强度" htmlFor={`${id}-effort`} description="支持状态由服务端验证。">
                <Input
                  id={`${id}-effort`}
                  value={effort}
                  disabled={inputDisabled}
                  onChange={e => {
                    edit();
                    setEffort(e.target.value);
                  }}
                />
              </SettingsRow>
              <SettingsRow label="最大输出 token" htmlFor={`${id}-tokens`}>
                <Input
                  id={`${id}-tokens`}
                  type="number"
                  min={1}
                  value={maxTokens}
                  disabled={inputDisabled}
                  onChange={e => {
                    edit();
                    setMaxTokens(Number(e.target.value));
                  }}
                />
              </SettingsRow>
              <SettingsRow label="请求超时（秒）" htmlFor={`${id}-timeout`}>
                <Input
                  id={`${id}-timeout`}
                  type="number"
                  min={1}
                  value={timeout}
                  disabled={inputDisabled}
                  onChange={e => {
                    edit();
                    setTimeout(Number(e.target.value));
                  }}
                />
              </SettingsRow>
            </SettingsGroup>
          </div>
        </details>
        {error && (
          <p role="alert" className="text-sm text-kb-warning">
            {error === 'unknown'
              ? '保存结果尚未确认，重试将沿用同一操作。'
              : error === 'conflict'
                ? '其他设备已修改此配置，输入已保留。'
                : error === 'storage'
                  ? '无法保存恢复意图，请检查浏览器存储。'
                  : '配置未保存，请检查输入。'}
          </p>
        )}
        {error === 'conflict' && (
          <div className="mb-3">
            {reloadFailed && (
              <p role="alert" className="text-sm text-kb-warning">
                读取失败，请重试。
              </p>
            )}
            <Button type="button" size="sm" disabled={busy} onClick={() => void reload()}>
              重新加载当前配置
            </Button>
          </div>
        )}
        <Button
          type="submit"
          variant="primary"
          disabled={busy || error === 'conflict' || (!!recovered?.requiresKey && !key)}
        >
          {busy ? '正在保存…' : error === 'unknown' ? '核实并重试' : '保存配置'}
        </Button>
      </form>
    </TooltipProvider>
  );
}
