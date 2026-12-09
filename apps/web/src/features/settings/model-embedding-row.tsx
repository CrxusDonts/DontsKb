import { BackendApiError } from '@dontskb/api-client';
import { Badge } from '@dontskb/ui/kit/badge';
import { Button } from '@dontskb/ui/kit/button';
import { Input } from '@dontskb/ui/kit/input';
import { Switch } from '@dontskb/ui/kit/switch';
import { QueryClientContext } from '@tanstack/react-query';
import { useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { queryKeys } from '../../app/query-keys';
import { definitelyRejected } from '../../ui/error-message';
import {
  embeddingStatusBadge,
  formatEmbeddingErrorCode,
  formatEmbeddingIndexSummary,
} from '../personal-agent/embedding-status';
import type {
  AgentEmbeddingApi,
  AgentEmbeddingSettings,
  AgentEmbeddingSettingsMutation,
} from '../personal-agent/personal-agent-api';
import type { AgentModelProvider } from './model-profiles-api';
import { SettingsRow } from './settings-layout';

const MIN_EMBEDDING_DIMENSIONS = 64;
const MAX_EMBEDDING_DIMENSIONS = 4000;

function parseDimensions(raw: string): { value: number | null; error: string | null } {
  const trimmed = raw.trim();
  if (!trimmed) return { value: null, error: null };
  if (!/^\d+$/.test(trimmed)) {
    return {
      value: null,
      error: `输出维度需为 ${MIN_EMBEDDING_DIMENSIONS} 到 ${MAX_EMBEDDING_DIMENSIONS} 之间的整数，或留空使用原生维度。`,
    };
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < MIN_EMBEDDING_DIMENSIONS || parsed > MAX_EMBEDDING_DIMENSIONS) {
    return {
      value: null,
      error: `输出维度需为 ${MIN_EMBEDDING_DIMENSIONS} 到 ${MAX_EMBEDDING_DIMENSIONS} 之间的整数，或留空使用原生维度。`,
    };
  }
  return { value: parsed, error: null };
}

export interface ModelEmbeddingRowProps {
  api: AgentEmbeddingApi;
  providers: AgentModelProvider[];
  onActiveProviderChange?: ((providerId: string | null) => void) | undefined;
  onAddProvider?: (() => void) | undefined;
}

export function ModelEmbeddingRow({ api, providers, onActiveProviderChange, onAddProvider }: ModelEmbeddingRowProps) {
  const queryClient = useContext(QueryClientContext);
  const providerSelectId = useId();
  const modelInputId = useId();
  const dimensionsInputId = useId();
  const dimensionsErrorId = useId();

  const activeProviders = useMemo(() => providers.filter(item => !item.archived), [providers]);
  const activeProvidersRef = useRef(activeProviders);
  activeProvidersRef.current = activeProviders;
  const onActiveProviderChangeRef = useRef(onActiveProviderChange);
  onActiveProviderChangeRef.current = onActiveProviderChange;

  const [saved, setSaved] = useState<AgentEmbeddingSettings | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [providerId, setProviderId] = useState('');
  const [modelName, setModelName] = useState('');
  const [dimensionsInput, setDimensionsInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [conflict, setConflict] = useState(false);
  const [pendingMutation, setPendingMutation] = useState<AgentEmbeddingSettingsMutation | null>(null);

  const mounted = useRef(true);
  const requestSeq = useRef(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      requestSeq.current++;
    };
  }, []);

  const syncFromServer = useCallback((data: AgentEmbeddingSettings) => {
    const validProvider =
      data.providerId && activeProvidersRef.current.some(item => item.id === data.providerId) ? data.providerId : '';
    setSaved(data);
    setEnabled(data.enabled);
    setProviderId(validProvider);
    setModelName(data.modelName ?? '');
    setDimensionsInput(data.dimensions != null ? String(data.dimensions) : '');
    setConflict(false);
    setPendingMutation(null);
    onActiveProviderChangeRef.current?.(data.enabled && data.providerId ? data.providerId : null);
  }, []);

  const load = useCallback(
    async (options?: { preserveDraftOnError?: boolean }) => {
      const current = ++requestSeq.current;
      setLoading(true);
      if (!options?.preserveDraftOnError) setLoadError(null);
      try {
        const data = await api.embeddingSettings();
        if (!mounted.current || current !== requestSeq.current) return;
        syncFromServer(data);
        setLoadError(null);
        setSaveNotice(null);
      } catch {
        if (!mounted.current || current !== requestSeq.current) return;
        if (options?.preserveDraftOnError) {
          setSaveNotice({ tone: 'error', text: '重新加载配置失败，当前草稿已保留，请重试。' });
        } else {
          setLoadError('无法读取语义检索配置，请重试。');
        }
      } finally {
        if (mounted.current && current === requestSeq.current) setLoading(false);
      }
    },
    [api, syncFromServer],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!saved?.providerId || providerId) return;
    if (activeProviders.some(item => item.id === saved.providerId)) {
      setProviderId(saved.providerId);
    }
  }, [activeProviders, providerId, saved?.providerId]);

  const selectedProvider = activeProviders.find(item => item.id === providerId) ?? null;
  const modelPlaceholder =
    selectedProvider?.apiStyle === 'gemini' ? 'gemini-embedding-001' : 'openai/text-embedding-3-small';
  const parsedDimensions = parseDimensions(dimensionsInput);
  const trimmedModel = modelName.trim();
  const busy = loading || saving || testing;

  const canTest = Boolean(selectedProvider && trimmedModel && !parsedDimensions.error && !busy);
  const canSave = Boolean(
    saved && !busy && !conflict && !parsedDimensions.error && (!enabled || (selectedProvider && trimmedModel)),
  );

  function markDraftEdited() {
    setTestResult(null);
    setSaveNotice(null);
    setPendingMutation(null);
  }

  async function handleTest() {
    if (!selectedProvider || !trimmedModel || parsedDimensions.error || busy) return;
    setTesting(true);
    setTestResult(null);
    try {
      const result = await api.testEmbeddingSettings({
        providerId: selectedProvider.id,
        modelName: trimmedModel,
        dimensions: parsedDimensions.value,
      });
      if (!mounted.current) return;
      if (result.ok) {
        const dims = result.dimensions != null ? `${result.dimensions} 维` : '已返回向量';
        setTestResult({ ok: true, text: `连接正常 · 维度 ${dims} · 耗时 ${result.latencyMs} ms` });
      } else {
        setTestResult({
          ok: false,
          text: `${formatEmbeddingErrorCode(result.errorCode)}（耗时 ${result.latencyMs} ms）`,
        });
      }
    } catch (failure) {
      if (!mounted.current) return;
      if (failure instanceof BackendApiError && failure.status >= 400 && failure.status < 500) {
        setTestResult({ ok: false, text: '所选服务商地址或模型参数无效，请检查服务商配置与模型名称。' });
      } else {
        setTestResult({ ok: false, text: '无法发起连接测试，请稍后重试。' });
      }
    } finally {
      if (mounted.current) setTesting(false);
    }
  }

  async function handleSave(retrying?: AgentEmbeddingSettingsMutation) {
    if (!saved || busy || parsedDimensions.error) return;
    if (!retrying && enabled && (!selectedProvider || !trimmedModel)) return;
    const payload: AgentEmbeddingSettingsMutation = retrying ?? {
      operationId: crypto.randomUUID(),
      baseRevision: saved.revision,
      enabled,
      providerId: selectedProvider ? selectedProvider.id : null,
      modelName: trimmedModel || null,
      dimensions: parsedDimensions.value,
    };
    setSaving(true);
    setSaveNotice(null);
    setPendingMutation(payload);
    try {
      const updated = await api.updateEmbeddingSettings(payload);
      if (!mounted.current) return;
      syncFromServer(updated);
      setSaveNotice({ tone: 'success', text: updated.enabled ? '语义检索配置已保存。' : '已关闭语义检索。' });
      if (queryClient) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.personalAgent.root });
      }
    } catch (failure) {
      if (!mounted.current) return;
      if (failure instanceof BackendApiError && failure.code === 'operation_conflict') {
        setSaveNotice({ tone: 'error', text: '保存结果尚未确认，点击「核实并重试」将沿用同一操作。' });
      } else if (
        failure instanceof BackendApiError &&
        (failure.code === 'revision_conflict' || failure.status === 409)
      ) {
        setPendingMutation(null);
        setConflict(true);
        setSaveNotice({ tone: 'error', text: '语义检索配置已在其他终端更新，当前草稿已保留，请重新加载配置。' });
      } else if (definitelyRejected(failure)) {
        setPendingMutation(null);
        setSaveNotice({ tone: 'error', text: '保存失败，请检查所选服务商地址、模型名称与维度设置。' });
      } else {
        setSaveNotice({ tone: 'error', text: '保存结果尚未确认，可点击「核实并重试」沿用同一操作。' });
      }
    } finally {
      if (mounted.current) setSaving(false);
    }
  }

  const badge = saved ? embeddingStatusBadge(saved.status.state) : null;

  return (
    <SettingsRow
      label="向量模型（语义检索）"
      description={saved ? formatEmbeddingIndexSummary(saved) : '复用下方服务商为长期记忆与历史任务提供语义召回。'}
      control={
        <div className="flex items-center gap-2.5">
          {badge && <Badge tone={badge.tone}>{badge.label}</Badge>}
          <Switch
            aria-label="启用语义检索"
            checked={enabled}
            disabled={loading || saving || !saved}
            onCheckedChange={checked => {
              setEnabled(checked);
              markDraftEdited();
            }}
          />
        </div>
      }
    >
      {loading && !saved && <p className="m-0 text-[12.5px] text-kb-ink-2">正在读取语义检索配置…</p>}
      {!saved && loadError && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-[12.5px] text-kb-danger">
          <span>{loadError}</span>
          <Button type="button" size="sm" variant="secondary" onClick={() => void load()}>
            重试
          </Button>
        </div>
      )}
      {saved && activeProviders.length === 0 && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-kb-tile border-[0.5px] border-dashed border-kb-hairline bg-kb-well/35 px-3.5 py-2.5 text-[12.5px] text-kb-ink-2">
            <span>暂无可用服务商，请先在下方点击「添加服务商」配置连接与密钥后再启用语义检索。</span>
            {onAddProvider && (
              <Button type="button" size="sm" variant="secondary" onClick={onAddProvider}>
                添加服务商
              </Button>
            )}
          </div>
          {saved.enabled && !enabled && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="primary"
                busy={saving}
                disabled={!canSave}
                onClick={() => void handleSave()}
              >
                保存
              </Button>
            </div>
          )}
          {saveNotice && (
            <p
              role={saveNotice.tone === 'error' ? 'alert' : 'status'}
              className={
                saveNotice.tone === 'error' ? 'm-0 text-[12px] text-kb-danger' : 'm-0 text-[12px] text-kb-ink-2'
              }
            >
              {saveNotice.text}
            </p>
          )}
        </div>
      )}
      {saved && activeProviders.length > 0 && (
        <div className="space-y-3">
          {saved.enabled && !saved.providerAvailable && !selectedProvider && (
            <p role="status" className="m-0 text-[12px] text-kb-warning">
              当前绑定的服务商不可用，请重新选择服务商或关闭语义检索后保存。
            </p>
          )}
          <div className="grid gap-3 @sm:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_136px]">
            <div className="min-w-0 space-y-1">
              <label htmlFor={providerSelectId} className="block text-[12px] font-medium text-kb-ink-2">
                服务商
              </label>
              <select
                id={providerSelectId}
                value={providerId}
                disabled={busy}
                onChange={event => {
                  setProviderId(event.target.value);
                  markDraftEdited();
                }}
                className="box-border h-9 w-full min-w-0 rounded-full border border-kb-field-border bg-kb-field-bg px-3.5 text-[13px] text-kb-ink outline-none transition-[color,background-color,box-shadow,border-color] duration-(--kb-dur-fast) hover:border-kb-line-strong focus-visible:border-kb-amber focus-visible:bg-kb-glass-solid focus-visible:ring-[3px] focus-visible:ring-kb-ring disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50"
              >
                <option value="">请选择服务商</option>
                {activeProviders.map(item => (
                  <option key={item.id} value={item.id}>
                    {item.name} · {item.apiStyle === 'gemini' ? 'Gemini' : 'Responses'}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-0 space-y-1">
              <label htmlFor={modelInputId} className="block text-[12px] font-medium text-kb-ink-2">
                向量模型
              </label>
              <Input
                id={modelInputId}
                value={modelName}
                placeholder={modelPlaceholder}
                maxLength={200}
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                disabled={busy}
                onChange={event => {
                  setModelName(event.target.value);
                  markDraftEdited();
                }}
              />
            </div>
            <div className="min-w-0 space-y-1">
              <label htmlFor={dimensionsInputId} className="block text-[12px] font-medium text-kb-ink-2">
                输出维度（可选）
              </label>
              <Input
                id={dimensionsInputId}
                type="number"
                inputMode="numeric"
                min={MIN_EMBEDDING_DIMENSIONS}
                max={MAX_EMBEDDING_DIMENSIONS}
                step={1}
                placeholder="默认原生"
                value={dimensionsInput}
                disabled={busy}
                aria-invalid={Boolean(parsedDimensions.error) || undefined}
                aria-describedby={parsedDimensions.error ? dimensionsErrorId : undefined}
                onChange={event => {
                  setDimensionsInput(event.target.value);
                  markDraftEdited();
                }}
              />
            </div>
          </div>
          {parsedDimensions.error && (
            <p id={dimensionsErrorId} role="alert" className="m-0 text-[12px] text-kb-danger">
              {parsedDimensions.error}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              busy={testing}
              disabled={!canTest}
              onClick={() => void handleTest()}
            >
              测试连接
            </Button>
            {pendingMutation ? (
              <Button
                type="button"
                size="sm"
                variant="primary"
                busy={saving}
                disabled={busy}
                onClick={() => void handleSave(pendingMutation)}
              >
                核实并重试
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="primary"
                busy={saving}
                disabled={!canSave}
                onClick={() => void handleSave()}
              >
                保存
              </Button>
            )}
            {conflict && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={loading || saving}
                onClick={() => void load({ preserveDraftOnError: true })}
              >
                重新加载配置
              </Button>
            )}
          </div>
          {testResult && (
            <p
              role={testResult.ok ? 'status' : 'alert'}
              className={testResult.ok ? 'm-0 text-[12px] text-kb-success' : 'm-0 text-[12px] text-kb-danger'}
            >
              {testResult.text}
            </p>
          )}
          {saveNotice && (
            <p
              role={saveNotice.tone === 'error' ? 'alert' : 'status'}
              className={
                saveNotice.tone === 'error' ? 'm-0 text-[12px] text-kb-danger' : 'm-0 text-[12px] text-kb-ink-2'
              }
            >
              {saveNotice.text}
            </p>
          )}
        </div>
      )}
    </SettingsRow>
  );
}
