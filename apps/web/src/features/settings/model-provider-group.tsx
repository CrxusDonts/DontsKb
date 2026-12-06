import { Badge } from '@dontskb/ui/kit/badge';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import { Tooltip } from '@dontskb/ui/kit/tooltip';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { formatContextWindowTokens } from '../../ui/format-utils';
import { useSelectImeGuard } from './model-profile-form-utils';
import type { ProfileSaveIntent } from './model-profile-intent';
import type { AgentModelProvider, ModelCatalog, ModelProfile } from './model-profiles-api';
import { SettingsGroup, SettingsRow } from './settings-layout';

export function ModelProviderGroup({
  provider,
  models,
  catalog,
  recoveries,
  embeddingProviderId,
  disabled,
  onAddModel,
  onEditProvider,
  onArchiveProvider,
  onToggleEnabled,
  onSetDefault,
  onEditProfile,
  onRequestArchiveProfile,
}: {
  provider: AgentModelProvider;
  models: ModelProfile[];
  catalog: ModelCatalog;
  recoveries: ProfileSaveIntent[];
  embeddingProviderId?: string | null | undefined;
  disabled: boolean;
  onAddModel: () => void;
  onEditProvider: () => void;
  onArchiveProvider: () => void;
  onToggleEnabled: (profile: ModelProfile) => void;
  onSetDefault: (profile: ModelProfile) => void;
  onEditProfile: (profile: ModelProfile) => void;
  onRequestArchiveProfile: (profile: ModelProfile) => void;
}) {
  const usedByEmbedding = Boolean(embeddingProviderId && embeddingProviderId === provider.id);
  const archiveButton = (
    <IconButton
      label={`移除服务商 ${provider.name}`}
      size="sm"
      icon={<Trash2 aria-hidden="true" />}
      disabled={disabled || usedByEmbedding}
      onClick={onArchiveProvider}
    />
  );
  return (
    <SettingsGroup
      title={`${provider.name} · ${provider.baseUrl}`}
      description={`${provider.apiStyle === 'gemini' ? 'Gemini' : 'Responses'}${provider.useProxy ? ' · 出站代理' : ''}`}
      badge={
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone="neutral">{models.length} 个模型</Badge>
          {usedByEmbedding && <Badge tone="primary">向量检索使用中</Badge>}
        </div>
      }
      actions={
        <>
          <Button size="sm" variant="primary" disabled={disabled} onClick={onAddModel}>
            <Plus size={15} aria-hidden="true" />
            添加模型
          </Button>
          <IconButton
            label={`编辑服务商 ${provider.name}`}
            size="sm"
            icon={<Pencil aria-hidden="true" />}
            onClick={onEditProvider}
          />
          {usedByEmbedding ? (
            <Tooltip content="当前正被向量检索使用，请先在上方默认模型中切换或关闭语义检索后再移除">
              <span className="inline-flex">{archiveButton}</span>
            </Tooltip>
          ) : (
            archiveButton
          )}
        </>
      }
    >
      {models.length ? (
        models.map(profile => {
          const hasProfileRecovery = recoveries.some(item => item.profile?.id === profile.id);
          const rowDisabled = disabled || hasProfileRecovery;
          const isDefault = catalog.defaultProfileId === profile.id && catalog.defaultSource === 'personal';
          return (
            <SettingsRow
              key={profile.id}
              label={profile.name}
              description={`${profile.modelName} · ${provider.name}${profile.enabled ? '' : ' · 已暂停'}${isDefault ? ' · 默认' : ''}`}
              control={
                <div className="flex flex-wrap items-center gap-1">
                  <Button size="sm" variant="ghost" disabled={rowDisabled} onClick={() => onToggleEnabled(profile)}>
                    {profile.enabled ? '暂停新任务' : '恢复新任务'}
                  </Button>
                  {profile.enabled && !isDefault && (
                    <Button size="sm" variant="ghost" disabled={rowDisabled} onClick={() => onSetDefault(profile)}>
                      设为默认
                    </Button>
                  )}
                  <Tooltip content="编辑">
                    <IconButton
                      label="编辑"
                      size="sm"
                      icon={<Pencil aria-hidden="true" />}
                      disabled={rowDisabled}
                      onClick={() => onEditProfile(profile)}
                    />
                  </Tooltip>
                  <Tooltip content="移除">
                    <IconButton
                      label="移除"
                      size="sm"
                      className="text-kb-danger hover:bg-kb-danger-tint hover:text-kb-danger"
                      icon={<Trash2 aria-hidden="true" />}
                      disabled={rowDisabled}
                      onClick={() => onRequestArchiveProfile(profile)}
                    />
                  </Tooltip>
                </div>
              }
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge tone={isDefault ? 'primary' : profile.enabled ? 'success' : 'warning'}>
                  {isDefault ? '默认' : profile.enabled ? '已启用' : '已暂停'}
                </Badge>
                {profile.supportsVision === true && <Badge tone="neutral">支持图片</Badge>}
                {profile.reasoningSummary && <Badge tone="neutral">推理摘要</Badge>}
                {profile.options.reasoningEffort && (
                  <Badge tone="neutral">推理 {profile.options.reasoningEffort}</Badge>
                )}
                {profile.options.contextWindowTokens != null && (
                  <Badge tone="neutral">上下文 {formatContextWindowTokens(profile.options.contextWindowTokens)}</Badge>
                )}
              </div>
            </SettingsRow>
          );
        })
      ) : (
        <SettingsRow label="还没有保存的模型" description="添加模型后可选择用于新会话。" />
      )}
    </SettingsGroup>
  );
}

export function ModelArchiveConfirmSection({
  archive,
  catalog,
  providers,
  options,
  replacement,
  onReplacementChange,
  canConfirm,
  disabled,
  onConfirm,
  onCancel,
}: {
  archive: ModelProfile;
  catalog: ModelCatalog;
  providers: AgentModelProvider[];
  options: ModelProfile[];
  replacement: string;
  onReplacementChange: (value: string) => void;
  canConfirm: boolean;
  disabled: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const selectGuard = useSelectImeGuard();
  const isDefaultPersonal = catalog.defaultSource === 'personal' && catalog.defaultProfileId === archive.id;

  return (
    <section
      aria-label="移除模型"
      className="kb-glass-panel my-4 grid gap-3 rounded-kb-panel border-[0.5px] border-solid border-kb-danger/30 bg-kb-danger-tint/70 p-4.5"
    >
      <p className="m-0 text-[13.5px] font-medium text-kb-ink">归档“{archive.name}”？已保存的历史任务不会改变。</p>
      {isDefaultPersonal && (
        <div className="grid max-w-[360px] gap-1.5">
          <label htmlFor="model-replacement" className="text-[12px] font-medium text-kb-ink">
            选择替代默认模型
          </label>
          <Select value={replacement} onValueChange={onReplacementChange}>
            <SelectTrigger
              id="model-replacement"
              className="w-full rounded-full border-[0.5px] border-kb-hairline bg-kb-well/70"
              {...selectGuard.triggerProps}
            >
              <SelectValue placeholder="请选择" />
            </SelectTrigger>
            <SelectContent {...selectGuard.contentProps}>
              {options.map(item => (
                <SelectItem value={item.id} key={item.id}>
                  {item.name} · {item.modelName} ·{' '}
                  {providers.find(provider => provider.id === item.providerId)?.name ?? '未知服务商'}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {!options.length && <p className="m-0 text-[12px] text-kb-warning">请先添加可用模型，再移除默认模型。</p>}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="danger" disabled={disabled || !canConfirm} onClick={onConfirm}>
          确认移除
        </Button>
        <Button size="sm" variant="ghost" disabled={disabled} onClick={onCancel}>
          取消
        </Button>
      </div>
    </section>
  );
}
