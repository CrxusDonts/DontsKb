import { BackendApiError } from '@dontskb/api-client';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Input } from '@dontskb/ui/kit/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import { Switch } from '@dontskb/ui/kit/switch';
import { TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { useBlocker } from '@tanstack/react-router';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { confirmAction } from '../../ui/confirm-action';
import {
  canonicalizeEfforts,
  EFFORT_AUTO_VALUE,
  EFFORT_PRESETS,
  effortShortLabel,
  previewModelEfforts,
  type ReasoningEffort,
} from '../personal-agent/composer/effort-options';
import { clearModelIntent, writeModelIntent } from './model-intent-storage';
import { type ProfileSaveIntent, profileIntentKey, readProfileIntents } from './model-profile-intent';
import type { AgentModelProvider, ModelProfile, ModelProfileMutation, ModelProfilesApi } from './model-profiles-api';
import { SettingsGroup, SettingsRow } from './settings-layout';

const DEFAULT_MAX_OUTPUT_TOKENS = 16384;
const MIN_CONTEXT_WINDOW_TOKENS = 8192;
const MAX_CONTEXT_WINDOW_TOKENS = 4000000;

function editableOutputCap(profile: ModelProfile | null) {
  return profile && profile.options.outputCapSource !== 'model_default' ? String(profile.options.maxOutputTokens) : '';
}

function editableContextWindow(profile: ModelProfile | null) {
  return profile?.options.contextWindowTokens != null ? String(profile.options.contextWindowTokens) : '';
}

function validateContextWindow(rawContextWindow: string, rawMaxTokens: string): string | null {
  const trimmed = rawContextWindow.trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < MIN_CONTEXT_WINDOW_TOKENS || parsed > MAX_CONTEXT_WINDOW_TOKENS) {
    return `上下文窗口需为 ${MIN_CONTEXT_WINDOW_TOKENS} 到 ${MAX_CONTEXT_WINDOW_TOKENS} 之间的整数。`;
  }
  const effectiveMaxOutput = rawMaxTokens.trim() === '' ? DEFAULT_MAX_OUTPUT_TOKENS : Number(rawMaxTokens.trim());
  if (Number.isFinite(effectiveMaxOutput) && parsed <= effectiveMaxOutput) {
    return `上下文窗口必须大于最大输出 token（当前 ${effectiveMaxOutput}）。`;
  }
  return null;
}

export function ModelProfileEditor({
  api,
  profile: initialProfile,
  onClose,
  onSaved,
  scope,
  recoveryIntent,
  providers,
  initialProviderId,
}: {
  api: ModelProfilesApi;
  providers: AgentModelProvider[];
  initialProviderId?: string | undefined;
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
  const initialProviderIdResolved = profile?.providerId ?? initialProviderId ?? providers[0]?.id ?? '';
  const initialProviderStyle = providers.find(item => item.id === initialProviderIdResolved)?.apiStyle ?? 'responses';
  const initialSummary = profile ? profile.reasoningSummary : initialProviderStyle === 'gemini';
  const [name, setName] = useState(savedBody?.name ?? profile?.name ?? '');
  const [providerId, setProviderId] = useState(savedBody?.providerId ?? initialProviderIdResolved);
  const providerStyle = providers.find(item => item.id === providerId)?.apiStyle ?? 'responses';
  const isGemini = providerStyle === 'gemini';
  const [modelName, setModelName] = useState(savedBody?.modelName ?? profile?.modelName ?? '');
  const [enabled, setEnabled] = useState(savedBody?.enabled ?? profile?.enabled ?? true);
  const [summary, setSummary] = useState(savedBody?.reasoningSummary ?? initialSummary);
  const summaryTouched = useRef(Boolean(profile || savedBody));
  const [effort, setEffort] = useState(savedBody?.reasoningEffort ?? profile?.options.reasoningEffort ?? '');
  const [customSupportedEfforts, setCustomSupportedEfforts] = useState<string[]>(() =>
    canonicalizeEfforts(savedBody?.supportedEfforts ?? profile?.supportedEfforts ?? []),
  );
  const effortPreview = previewModelEfforts(providerStyle, modelName, customSupportedEfforts);
  const geminiUnsupported = isGemini && effortPreview.allowedEfforts.length === 0;
  const effectiveEfforts = geminiUnsupported ? [] : effortPreview.efforts;
  const effectiveDefaultEffort = !geminiUnsupported && effort && effectiveEfforts.includes(effort) ? effort : '';
  const availablePresets = EFFORT_PRESETS.filter(preset =>
    preset.efforts.every(item => effortPreview.allowedEfforts.includes(item)),
  );
  const [vision, setVision] = useState(
    (savedBody?.supportsVision ?? profile?.supportsVision) === true
      ? 'supported'
      : (savedBody?.supportsVision ?? profile?.supportsVision) === false
        ? 'unsupported'
        : 'unknown',
  );
  const [maxTokens, setMaxTokens] = useState(
    savedBody ? String(savedBody.maxOutputTokens ?? '') : editableOutputCap(profile),
  );
  const [contextWindow, setContextWindow] = useState(
    savedBody ? String(savedBody.contextWindowTokens ?? '') : editableContextWindow(profile),
  );
  const [timeout, setTimeout] = useState(
    savedBody?.requestTimeoutSeconds ?? profile?.options.requestTimeoutSeconds ?? 180,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'unknown' | 'conflict' | 'invalid' | 'storage' | null>(
    recovered ? 'unknown' : null,
  );
  const [validationMessage, setValidationMessage] = useState<string | null>(null);
  const pending = useRef<ModelProfileMutation | null>(savedBody ?? null);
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
    providerId !== initialProviderIdResolved ||
    modelName !== (profile?.modelName ?? '') ||
    enabled !== (profile?.enabled ?? true) ||
    summary !== initialSummary ||
    effort !== (profile?.options.reasoningEffort ?? '') ||
    maxTokens !== editableOutputCap(profile) ||
    contextWindow !== editableContextWindow(profile) ||
    timeout !== (profile?.options.requestTimeoutSeconds ?? 180) ||
    canonicalizeEfforts(customSupportedEfforts).join(',') !==
      canonicalizeEfforts(profile?.supportedEfforts).join(',') ||
    vision !==
      (profile?.supportsVision === true ? 'supported' : profile?.supportsVision === false ? 'unsupported' : 'unknown');
  useBlocker({
    disabled: !dirty && error !== 'unknown' && !busy,
    enableBeforeUnload: dirty || error === 'unknown' || busy,
    shouldBlockFn: async () => {
      if (busy) return true;
      if (error === 'unknown') {
        return !(await confirmAction('操作尚未确认，离开后可恢复。', {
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
    setValidationMessage(null);
    setError(null);
  }
  async function save() {
    if (busy || composing.current || error === 'conflict') return;
    const trimmedMaxTokens = maxTokens.trim();
    const trimmedContextWindow = contextWindow.trim();
    if (!pending.current) {
      if (!providerId) {
        setValidationMessage('请选择服务商。');
        setError('invalid');
        return;
      }
      if (
        trimmedMaxTokens !== '' &&
        (!Number.isInteger(Number(trimmedMaxTokens)) ||
          Number(trimmedMaxTokens) < 1 ||
          Number(trimmedMaxTokens) > 2147483647)
      ) {
        setValidationMessage('最大输出 token 需为正整数。');
        setError('invalid');
        return;
      }
      const contextWindowError = validateContextWindow(trimmedContextWindow, trimmedMaxTokens);
      if (contextWindowError) {
        setValidationMessage(contextWindowError);
        setError('invalid');
        return;
      }
    }
    const allowedSet = new Set<string>(effortPreview.allowedEfforts);
    const sanitizedCustomEfforts = geminiUnsupported
      ? []
      : canonicalizeEfforts(customSupportedEfforts).filter(value => allowedSet.has(value));
    const input = pending.current
      ? pending.current
      : {
          operationId: crypto.randomUUID(),
          baseRevision: profile?.revision ?? 0,
          name,
          providerId,
          modelName,
          enabled,
          reasoningSummary: geminiUnsupported ? false : summary,
          reasoningEffort: effectiveDefaultEffort || null,
          maxOutputTokens: trimmedMaxTokens === '' ? null : Number(trimmedMaxTokens),
          contextWindowTokens: trimmedContextWindow === '' ? null : Number(trimmedContextWindow),
          requestTimeoutSeconds: timeout,
          supportedEfforts: sanitizedCustomEfforts,
          supportsVision: vision === 'unknown' ? null : vision === 'supported',
        };
    const safeBody = input;
    try {
      if (!recovered && readProfileIntents(scope).some(item => item.body.operationId !== input.operationId)) {
        setError('storage');
        return;
      }
      writeModelIntent(profileIntentKey(scope), input.operationId, { profile, body: safeBody, requiresKey: false });
    } catch {
      setError('storage');
      return;
    }
    pending.current = input;
    setBusy(true);
    setValidationMessage(null);
    setError(null);
    try {
      if (profile) await api.update(profile.id, input);
      else await api.create(input);
      if (!mounted.current) return;
      clearModelIntent(profileIntentKey(scope), input.operationId);
      pending.current = null;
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
      setProviderId(current.providerId);
      setModelName(current.modelName);
      setEnabled(current.enabled);
      setSummary(current.reasoningSummary ?? false);
      setEffort(current.options.reasoningEffort ?? '');
      setCustomSupportedEfforts(canonicalizeEfforts(current.supportedEfforts));
      setVision(
        current.supportsVision === true ? 'supported' : current.supportsVision === false ? 'unsupported' : 'unknown',
      );
      setMaxTokens(editableOutputCap(current));
      setContextWindow(editableContextWindow(current));
      setTimeout(current.options.requestTimeoutSeconds);
      pending.current = null;
      setValidationMessage(null);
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
  function syncEffortsForTarget(nextStyle: string, nextModelName: string, nextCustom: string[]) {
    const nextPreview = previewModelEfforts(nextStyle, nextModelName, nextCustom);
    const nextAllowed = new Set<string>(nextPreview.allowedEfforts);
    const filteredCustom =
      nextStyle === 'gemini' && nextPreview.allowedEfforts.length === 0
        ? []
        : canonicalizeEfforts(nextCustom).filter(item => nextAllowed.has(item));
    setCustomSupportedEfforts(filteredCustom);
    const finalPreview = previewModelEfforts(nextStyle, nextModelName, filteredCustom);
    const finalEfforts = nextStyle === 'gemini' && finalPreview.allowedEfforts.length === 0 ? [] : finalPreview.efforts;
    if (effort && !finalEfforts.includes(effort)) {
      setEffort('');
    }
  }
  function applyEffortPreset(presetEfforts: readonly ReasoningEffort[]) {
    edit();
    const next = canonicalizeEfforts(presetEfforts);
    setCustomSupportedEfforts(next);
    const nextEffective = previewModelEfforts(providerStyle, modelName, next).efforts;
    if (effort && !nextEffective.includes(effort)) {
      setEffort('');
    }
  }
  function toggleEffortChip(effortValue: ReasoningEffort) {
    edit();
    const base = customSupportedEfforts.length > 0 ? customSupportedEfforts : effectiveEfforts;
    const next = base.includes(effortValue)
      ? base.filter(item => item !== effortValue)
      : canonicalizeEfforts([...base, effortValue]);
    setCustomSupportedEfforts(next);
    const nextEffective = previewModelEfforts(providerStyle, modelName, next).efforts;
    if (effort && !nextEffective.includes(effort)) {
      setEffort('');
    }
  }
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
          <h2 className="m-0 font-kb-ui text-[18px] font-semibold text-kb-ink">{profile ? '编辑模型' : '添加模型'}</h2>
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
          <SettingsRow label="服务商" htmlFor={`${id}-provider`}>
            <Select
              required
              value={providerId || undefined}
              disabled={inputDisabled || !!profile}
              onValueChange={value => {
                edit();
                setProviderId(value);
                const nextStyle = providers.find(item => item.id === value)?.apiStyle ?? 'responses';
                if (!summaryTouched.current) {
                  setSummary(nextStyle === 'gemini');
                }
                syncEffortsForTarget(nextStyle, modelName, customSupportedEfforts);
              }}
            >
              <SelectTrigger id={`${id}-provider`} aria-label="服务商" className="w-full">
                <SelectValue placeholder="选择服务商" />
              </SelectTrigger>
              <SelectContent>
                {providers.map(provider => (
                  <SelectItem key={provider.id} value={provider.id}>
                    {provider.name} · {provider.baseUrl}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </SettingsRow>
          <SettingsRow
            label="模型标识"
            htmlFor={`${id}-model`}
            {...(isGemini ? { description: '仅允许字母、数字、点、下划线和连字符，不能包含连续的点。' } : {})}
          >
            <Input
              id={`${id}-model`}
              pattern={isGemini ? '(?!.*\\.\\.)[A-Za-z0-9._\\-]+' : undefined}
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              required
              maxLength={200}
              value={modelName}
              disabled={inputDisabled}
              onChange={e => {
                edit();
                const nextModel = e.target.value;
                setModelName(nextModel);
                syncEffortsForTarget(providerStyle, nextModel, customSupportedEfforts);
              }}
            />
          </SettingsRow>
        </SettingsGroup>
        <details className="group mb-5">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 px-[18px] py-2 text-[14px] font-semibold text-kb-ink-2 select-none hover:text-kb-ink [&::-webkit-details-marker]:hidden">
            <ChevronRight
              size={15}
              aria-hidden="true"
              className="text-kb-ink-2 transition-transform group-open:rotate-90"
            />
            高级设置
          </summary>
          <div className="mt-2">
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
                {...(geminiUnsupported ? { description: '当前模型不支持思考强度配置' } : {})}
                control={
                  <Switch
                    aria-label="显示推理摘要"
                    checked={geminiUnsupported ? false : summary}
                    disabled={inputDisabled || geminiUnsupported}
                    onCheckedChange={value => {
                      edit();
                      summaryTouched.current = true;
                      setSummary(value);
                    }}
                  />
                }
              />
              <SettingsRow
                label="支持的思考强度"
                description={
                  geminiUnsupported
                    ? '当前模型不支持思考强度配置'
                    : customSupportedEfforts.length > 0
                      ? `已自定义：${customSupportedEfforts.map(effortShortLabel).join(' / ')}`
                      : effectiveEfforts.length > 0
                        ? `自动识别：${effectiveEfforts.map(effortShortLabel).join(' / ')}`
                        : '未自动识别（未知模型），可一键启用预设'
                }
              >
                {!geminiUnsupported && (
                  <div className="grid gap-2.5">
                    <div role="group" aria-label="思考强度预设" className="flex flex-wrap items-center gap-1.5">
                      {availablePresets.map(preset => {
                        const active =
                          preset.efforts.length === 0
                            ? customSupportedEfforts.length === 0
                            : customSupportedEfforts.join(',') === preset.efforts.join(',');
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            disabled={inputDisabled}
                            aria-pressed={active}
                            onClick={() => applyEffortPreset(preset.efforts)}
                            className={cn(
                              'inline-flex h-7 cursor-pointer items-center rounded-full border-0 px-3 text-[13px] font-medium transition-colors duration-(--kb-dur-fast) disabled:cursor-not-allowed disabled:opacity-45',
                              active
                                ? 'bg-kb-accent-soft text-kb-accent-fg'
                                : 'bg-kb-well text-kb-ink-2 hover:text-kb-ink',
                            )}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>
                    <div role="group" aria-label="自定义思考强度档位" className="flex flex-wrap items-center gap-1.5">
                      {effortPreview.allowedEfforts.map(item => {
                        const active = effectiveEfforts.includes(item);
                        return (
                          <button
                            key={item}
                            type="button"
                            data-effort={item}
                            disabled={inputDisabled}
                            aria-pressed={active}
                            title={item}
                            onClick={() => toggleEffortChip(item)}
                            className={cn(
                              'inline-flex h-7 cursor-pointer items-center rounded-full border-0 px-3 text-[13px] font-medium transition-colors duration-(--kb-dur-fast) disabled:cursor-not-allowed disabled:opacity-45',
                              active
                                ? 'bg-(--kb-segment-thumb) text-kb-ink shadow-kb-segment'
                                : 'bg-kb-well text-kb-ink-2 hover:text-kb-ink',
                            )}
                          >
                            {effortShortLabel(item)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </SettingsRow>
              <SettingsRow
                label="默认思考强度"
                htmlFor={`${id}-effort`}
                description={
                  geminiUnsupported
                    ? '当前模型不支持思考强度配置'
                    : effectiveEfforts.length > 0
                      ? '会话未单独覆盖时沿用此默认值。'
                      : '先启用支持的思考强度后可指定默认值。'
                }
              >
                <Select
                  value={effectiveDefaultEffort || EFFORT_AUTO_VALUE}
                  disabled={inputDisabled || geminiUnsupported || effectiveEfforts.length === 0}
                  onValueChange={value => {
                    edit();
                    setEffort(value === EFFORT_AUTO_VALUE ? '' : value);
                  }}
                >
                  <SelectTrigger
                    id={`${id}-effort`}
                    aria-label="默认思考强度"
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
                    <SelectItem value={EFFORT_AUTO_VALUE}>自动（由模型决定）</SelectItem>
                    {effectiveEfforts.map(item => (
                      <SelectItem key={item} value={item}>
                        {effortShortLabel(item)}（{item}）
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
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
              <SettingsRow label="最大输出 token" htmlFor={`${id}-tokens`}>
                <Input
                  id={`${id}-tokens`}
                  type="number"
                  min={1}
                  placeholder="自动"
                  value={maxTokens}
                  disabled={inputDisabled}
                  onChange={e => {
                    edit();
                    setMaxTokens(e.target.value);
                  }}
                />
              </SettingsRow>
              <SettingsRow
                label="上下文窗口（tokens）"
                htmlFor={`${id}-context-window`}
                description="如 128000 / 200000；达到约 75%~80% 或超限时自动压缩上下文"
              >
                <Input
                  id={`${id}-context-window`}
                  type="number"
                  step="any"
                  inputMode="numeric"
                  placeholder="留空自动（按模型推断）"
                  aria-invalid={
                    error === 'invalid' && validateContextWindow(contextWindow, maxTokens) !== null ? true : undefined
                  }
                  value={contextWindow}
                  disabled={inputDisabled}
                  onChange={e => {
                    edit();
                    setContextWindow(e.target.value);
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
                  : (validationMessage ?? '配置未保存，请检查输入。')}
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
          busy={busy}
          aria-label={busy ? '正在保存…' : undefined}
          type="submit"
          variant="primary"
          disabled={busy || error === 'conflict'}
        >
          {error === 'unknown' ? '核实并重试' : '保存配置'}
        </Button>
      </form>
    </TooltipProvider>
  );
}
