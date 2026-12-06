import { BackendApiError } from '@dontskb/api-client';
import { Badge } from '@dontskb/ui/kit/badge';
import { Button } from '@dontskb/ui/kit/button';
import { TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { useQueryClient } from '@tanstack/react-query';
import { Sparkles } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { queryKeys } from '../../app/query-keys';
import { confirmAction } from '../../ui/confirm-action';
import { SettingsListSkeleton } from '../../ui/settings-list-skeleton';
import type { AgentEmbeddingApi } from '../personal-agent/personal-agent-api';
import { readAllModelCatalog } from './model-catalog-snapshot';
import { ModelEmbeddingRow } from './model-embedding-row';
import { clearModelIntent, listModelIntents, writeModelIntent } from './model-intent-storage';
import { ModelProfileEditor } from './model-profile-editor';
import { type ProfileSaveIntent, readProfileIntents } from './model-profile-intent';
import type {
  AgentModelProvider,
  ModelArchiveMutation,
  ModelCatalog,
  ModelDefaultMutation,
  ModelProfile,
  ModelProfileMutation,
  ModelProfilesApi,
  ModelSelection,
} from './model-profiles-api';
import { ModelProviderEditor, type ProviderIntent, readProviderIntents } from './model-provider-editor';
import { ModelArchiveConfirmSection, ModelProviderGroup } from './model-provider-group';
import { SettingsGroup, SettingsRow } from './settings-layout';

type Intent =
  | { kind: 'default'; body: ModelDefaultMutation }
  | { kind: 'archive'; id: string; body: ModelArchiveMutation }
  | { kind: 'provider-archive'; id: string; body: ModelArchiveMutation }
  | { kind: 'update'; id: string; body: ModelProfileMutation };

export function ModelProfilesPanel({
  api,
  embeddingApi,
  scope = 'test',
}: {
  api: ModelProfilesApi;
  embeddingApi?: AgentEmbeddingApi | undefined;
  scope?: string;
}) {
  const intentKey = `dontskb:model-profiles-intent:v1:${scope}`;
  const readIntent = (): Intent | null => {
    try {
      const value = listModelIntents(intentKey)[0] as Intent | null;
      if (
        !value ||
        !['default', 'archive', 'provider-archive', 'update'].includes(value.kind) ||
        !/^[0-9a-f-]{36}$/i.test(value.body.operationId)
      )
        return null;
      return value;
    } catch {
      return null;
    }
  };
  const cache = useQueryClient();
  const [providers, setProviders] = useState<AgentModelProvider[]>([]);
  const [embeddingProviderId, setEmbeddingProviderId] = useState<string | null>(null);
  const [providerRecovery, setProviderRecovery] = useState<ProviderIntent | null>(null);
  const providerRecoveries = readProviderIntents(scope);
  const [providerEditor, setProviderEditor] = useState<AgentModelProvider | 'new' | null>(null);
  const [providerForModel, setProviderForModel] = useState<string>();
  const [catalog, setCatalog] = useState<ModelCatalog | null>(null);
  const [editor, setEditor] = useState<ModelProfile | 'new' | null>(null);
  const [, setRecoveryVersion] = useState(0);
  const [selectedRecovery, setSelectedRecovery] = useState<ProfileSaveIntent | null>(null);
  const recoveries = readProfileIntents(scope);
  const [archive, setArchive] = useState<ModelProfile | null>(null);
  const [replacement, setReplacement] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Intent | null>(readIntent);
  const [error, setError] = useState<string | null>(() => (pending ? '操作结果尚未确认，重试将沿用同一操作。' : null));
  const request = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      request.current++;
    };
  }, []);

  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key?.startsWith('dontskb:model-')) {
        setRecoveryVersion(v => v + 1);
        if (!busy) {
          const value = readIntent();
          setPending(value);
          if (value) setError('操作结果尚未确认，重试将沿用同一操作。');
        }
      }
    };
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, [scope, busy]);

  const load = useCallback(async () => {
    const current = ++request.current;
    setBusy(true);
    if (!pending) setError(null);
    try {
      const { providers: freshProviders, ...page } = await readAllModelCatalog(api);
      if (!mounted.current || current !== request.current) return;
      setProviders(freshProviders.filter(item => !item.archived));
      setCatalog(page);
    } catch {
      if (mounted.current && current === request.current) setError('无法读取模型目录，请重试。');
    } finally {
      if (mounted.current && current === request.current) setBusy(false);
    }
  }, [api, pending]);

  useEffect(() => {
    void load();
  }, [api]);

  function selection(profile: ModelProfile): ModelSelection {
    return {
      source: 'personal',
      profileId: profile.id,
      expectedModelVersion: profile.configurationVersionId,
      expectedRevision: profile.revision,
      catalogRevision: catalog!.revision,
    };
  }

  function replacementSelection(value: string): ModelSelection | null {
    const profile = catalog?.items.find(item => item.id === value && item.enabled && !item.archived);
    return profile ? selection(profile) : null;
  }

  async function execute(intent: Intent) {
    if (busy) return;
    try {
      const existing = readIntent();
      if (existing && existing.body.operationId !== intent.body.operationId) {
        setPending(existing);
        setError('已有未确认的模型操作，请在原页面核实。');
        return;
      }
      writeModelIntent(intentKey, intent.body.operationId, intent);
    } catch {
      setError('无法保存操作意图，请检查浏览器存储。');
      return;
    }
    setPending(intent);
    setBusy(true);
    setError(null);
    try {
      if (intent.kind === 'default') await api.selectDefault(intent.body);
      else if (intent.kind === 'archive') await api.archive(intent.id, intent.body);
      else if (intent.kind === 'provider-archive') await api.archiveProvider(intent.id, intent.body);
      else await api.update(intent.id, intent.body);
      if (!mounted.current) return;
      clearModelIntent(intentKey, intent.body.operationId);
      const remainingIntent = readIntent();
      setPending(remainingIntent);
      if (remainingIntent) setError('操作结果尚未确认，重试将沿用同一操作。');
      setArchive(null);
      setReplacement('');
      await load();
      if (remainingIntent) setError('操作结果尚未确认，重试将沿用同一操作。');
      void cache.invalidateQueries({ queryKey: queryKeys.personalAgent.root });
    } catch (failure) {
      if (!mounted.current) return;
      if (failure instanceof BackendApiError && failure.code === 'operation_conflict') {
        setError('操作结果尚未确认，重试将沿用同一操作。');
      } else if (
        failure instanceof BackendApiError &&
        (failure.code === 'revision_conflict' || failure.status === 409)
      ) {
        clearModelIntent(intentKey, intent.body.operationId);
        setPending(readIntent());
        setError('模型目录已变化，请重新读取后再操作。');
      } else if (failure instanceof BackendApiError && failure.status >= 400 && failure.status < 500) {
        clearModelIntent(intentKey, intent.body.operationId);
        setPending(readIntent());
        setError(
          intent.kind === 'provider-archive'
            ? '无法移除服务商，请先移除其所有模型，并确认未在向量检索中使用。'
            : '操作未保存，请检查模型状态。',
        );
      } else setError('操作结果尚未确认，重试将沿用同一操作。');
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  if (providerEditor)
    return (
      <ModelProviderEditor
        api={api}
        scope={scope}
        recovery={providerRecovery}
        provider={providerEditor === 'new' ? null : providerEditor}
        onClose={() => {
          setProviderEditor(null);
          setProviderRecovery(null);
        }}
        onSaved={() => {
          setProviderEditor(null);
          setProviderRecovery(null);
          void load();
          void cache.invalidateQueries({ queryKey: queryKeys.personalAgent.root });
        }}
      />
    );

  if (editor)
    return (
      <ModelProfileEditor
        key={editor === 'new' ? 'new' : editor.id}
        api={api}
        providers={providers}
        initialProviderId={providerForModel}
        profile={editor === 'new' ? null : editor}
        scope={scope}
        recoveryIntent={selectedRecovery}
        onClose={() => {
          setRecoveryVersion(v => v + 1);
          setSelectedRecovery(null);
          setEditor(null);
        }}
        onSaved={() => {
          setRecoveryVersion(v => v + 1);
          setSelectedRecovery(null);
          setEditor(null);
          void load();
          void cache.invalidateQueries({ queryKey: queryKeys.personalAgent.root });
        }}
      />
    );

  if (!catalog) {
    if (error) {
      return (
        <div
          role="alert"
          className="flex items-center gap-3 rounded-kb-tile border-[0.5px] border-kb-danger/25 bg-kb-danger-tint/70 px-4 py-3 text-sm text-kb-ink"
        >
          <span>{error}</span>
          <Button size="sm" onClick={() => void load()}>
            重新读取
          </Button>
        </div>
      );
    }
    return (
      <div className="kb-glass-panel rounded-kb-panel">
        <SettingsListSkeleton label="正在读取模型目录…" rows={3} />
      </div>
    );
  }

  const defaultProfile = catalog.defaultProfileId
    ? (catalog.items.find(item => item.id === catalog.defaultProfileId) ?? null)
    : null;
  const currentDefault = catalog.defaultProfileId ? (defaultProfile?.name ?? '已选择的模型') : '选择默认模型';
  const options = catalog.items.filter(item => item.id !== archive?.id && item.enabled && !item.archived);
  const canConfirmArchive =
    !archive ||
    catalog.defaultSource !== 'personal' ||
    catalog.defaultProfileId !== archive.id ||
    Boolean(replacementSelection(replacement));

  return (
    <TooltipProvider>
      <div className="min-w-0">
        {recoveries.map(item => (
          <div
            key={item.body.operationId}
            role="status"
            className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-kb-tile border-[0.5px] border-solid border-kb-warning/30 bg-kb-warning-tint px-4 py-3 text-[13px] text-kb-ink"
          >
            <span>有未确认的模型保存：{item.body.name}。</span>
            <Button
              size="sm"
              disabled={busy || !!pending}
              onClick={() => {
                setSelectedRecovery(item);
                setEditor(item.profile ?? 'new');
              }}
            >
              恢复未确认保存
            </Button>
          </div>
        ))}
        {providerRecoveries.map(item => (
          <div key={item.body.operationId} role="status" className="mb-4 flex items-center gap-2 text-sm">
            有未确认的服务商保存：{item.body.name}。
            <Button
              size="sm"
              onClick={() => {
                setProviderRecovery(item);
                setProviderEditor(item.provider ?? 'new');
              }}
            >
              恢复服务商保存
            </Button>
          </div>
        ))}
        <SettingsGroup
          title="默认模型"
          icon={<Sparkles size={15} />}
          description="为对话与语义检索分配默认模型，共同复用下方服务商的连接与凭据。"
        >
          <SettingsRow
            label="对话模型"
            description={
              defaultProfile
                ? `${defaultProfile.name} · ${defaultProfile.modelName}（只影响新会话；已有会话保留自己的选择）`
                : catalog.items.length > 0
                  ? '尚未指定个人默认模型，可在下方模型列表中点击「设为默认」。'
                  : '添加模型后即可将其设为新会话的默认模型。'
            }
            control={
              defaultProfile ? (
                <Badge tone="primary">默认</Badge>
              ) : (
                <Badge tone="neutral">{currentDefault}</Badge>
              )
            }
          />
          {embeddingApi && typeof embeddingApi.embeddingSettings === 'function' && (
            <ModelEmbeddingRow
              api={embeddingApi}
              providers={providers}
              onActiveProviderChange={setEmbeddingProviderId}
              onAddProvider={() => setProviderEditor('new')}
            />
          )}
        </SettingsGroup>
        <div className="mb-4 flex items-center justify-between gap-2 px-[18px]">
          <div>
            <h2 className="m-0 font-kb-ui text-[17px] font-semibold text-kb-ink">服务商</h2>
            <p className="mt-1 mb-0 text-[12.5px] text-kb-ink-2">每个服务商共用连接信息，可添加多个模型。</p>
          </div>
          <Button size="sm" variant="primary" onClick={() => setProviderEditor('new')}>
            添加服务商
          </Button>
        </div>
        {providers.length ? (
          providers.map(provider => (
            <ModelProviderGroup
              key={provider.id}
              provider={provider}
              models={catalog.items.filter(profile => profile.providerId === provider.id)}
              catalog={catalog}
              recoveries={recoveries}
              embeddingProviderId={embeddingProviderId}
              disabled={busy || !!pending}
              onAddModel={() => {
                setProviderForModel(provider.id);
                setEditor('new');
              }}
              onEditProvider={() => setProviderEditor(provider)}
              onArchiveProvider={() => {
                void confirmAction(`请先移除服务商“${provider.name}”下的所有模型，确认后将归档该服务商。`, {
                  title: `归档服务商“${provider.name}”？`,
                  confirmLabel: '归档服务商',
                  cancelLabel: '取消',
                }).then(confirmed => {
                  if (!confirmed || !mounted.current) return;
                  void execute({
                    kind: 'provider-archive',
                    id: provider.id,
                    body: {
                      operationId: crypto.randomUUID(),
                      baseRevision: provider.revision,
                      catalogRevision: catalog.revision,
                      replacement: null,
                    },
                  });
                });
              }}
              onToggleEnabled={profile =>
                void execute({
                  kind: 'update',
                  id: profile.id,
                  body: {
                    operationId: crypto.randomUUID(),
                    baseRevision: profile.revision,
                    name: profile.name,
                    providerId: profile.providerId,
                    modelName: profile.modelName,
                    enabled: !profile.enabled,
                    reasoningSummary: profile.reasoningSummary,
                    reasoningEffort: profile.options.reasoningEffort ?? null,
                    maxOutputTokens:
                      profile.options.outputCapSource === 'model_default' ? null : profile.options.maxOutputTokens,
                    contextWindowTokens: profile.options.contextWindowTokens ?? null,
                    requestTimeoutSeconds: profile.options.requestTimeoutSeconds,
                    supportedEfforts: profile.supportedEfforts,
                    supportsVision: profile.supportsVision ?? null,
                  },
                })
              }
              onSetDefault={profile =>
                void execute({
                  kind: 'default',
                  body: {
                    operationId: crypto.randomUUID(),
                    catalogRevision: catalog.revision,
                    selection: selection(profile),
                  },
                })
              }
              onEditProfile={profile => setEditor(profile)}
              onRequestArchiveProfile={profile => {
                setArchive(profile);
                setReplacement('');
              }}
            />
          ))
        ) : (
          <p className="text-sm text-kb-fg-muted">还没有服务商，请先添加服务商。</p>
        )}
        {archive && (
          <ModelArchiveConfirmSection
            archive={archive}
            catalog={catalog}
            providers={providers}
            options={options}
            replacement={replacement}
            onReplacementChange={setReplacement}
            canConfirm={canConfirmArchive}
            disabled={busy || !!pending}
            onConfirm={() =>
              void execute({
                kind: 'archive',
                id: archive.id,
                body: {
                  operationId: crypto.randomUUID(),
                  baseRevision: archive.revision,
                  catalogRevision: catalog.revision,
                  replacement: replacementSelection(replacement),
                },
              })
            }
            onCancel={() => setArchive(null)}
          />
        )}
        {error && (
          <div
            role="alert"
            className="my-4 flex flex-wrap items-center justify-between gap-2 rounded-kb-tile border-[0.5px] border-solid border-kb-warning/30 bg-kb-warning-tint px-4 py-3 text-[13px] text-kb-ink"
          >
            <span>{error}</span>
            {pending ? (
              <Button size="sm" disabled={busy} onClick={() => void execute(pending)}>
                核实并重试
              </Button>
            ) : (
              <Button size="sm" disabled={busy} onClick={() => void load()}>
                重新读取
              </Button>
            )}
          </div>
        )}
      </div>
    </TooltipProvider>
  );
}
