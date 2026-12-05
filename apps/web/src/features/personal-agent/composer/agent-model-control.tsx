import { ModelSelector, type ModelGroup } from '../cuelark/model-selector';
import type { AgentModelProvider, ModelProfile } from '../../settings/model-profiles-api';

const compareNames = new Intl.Collator('zh-CN', { numeric: true }).compare;

export function groupModelChoices(profiles: ModelProfile[], providers: AgentModelProvider[]): ModelGroup[] {
  const byProvider = new Map<string, ModelProfile[]>();
  for (const profile of profiles) {
    if (!profile.enabled || profile.archived) continue;
    const members = byProvider.get(profile.providerId);
    if (members) members.push(profile);
    else byProvider.set(profile.providerId, [profile]);
  }
  const groups: ModelGroup[] = [];
  for (const [id, members] of byProvider) {
    const provider = providers.find(p => p.id === id);
    let name = provider?.name ?? '未知服务商';
    if (provider && providers.some(p => p.id !== id && byProvider.has(p.id) && p.name === name)) {
      const sameAddress = providers.some(
        p => p.id !== id && byProvider.has(p.id) && p.name === name && p.baseUrl === provider.baseUrl,
      );
      name += ' · ' + (sameAddress ? id.slice(0, 8) : provider.baseUrl.replace(/^https?:\/\//, ''));
    }
    const models = members.map(model => {
      const others = members.filter(other => other.id !== model.id && other.name === model.name);
      let detail: string | undefined;
      if (others.length) {
        detail = others.some(other => other.modelName === model.modelName) ? model.id.slice(0, 8) : model.modelName;
      }
      return { id: model.id, name: model.name, detail };
    });
    models.sort(
      (a, b) =>
        compareNames(a.name, b.name) || compareNames(a.detail ?? '', b.detail ?? '') || a.id.localeCompare(b.id),
    );
    groups.push({ id, name, models });
  }
  return groups.sort((a, b) => compareNames(a.name, b.name) || a.id.localeCompare(b.id));
}

export interface AgentModelChoice {
  label: string;
  groups: ModelGroup[];
  selectedId?: string | undefined;
  onChoose: (id: string) => Promise<unknown>;
  pending: boolean;
  loading?: boolean | undefined;
  error?: string | null | undefined;
  unresolved?: boolean | undefined;
  onRetry?: (() => Promise<unknown>) | undefined;
}

export function AgentModelControl({
  choice,
  disabled,
  align = 'end',
  compact = false,
}: {
  choice: AgentModelChoice;
  disabled: boolean;
  align?: 'start' | 'end';
  compact?: boolean;
}) {
  return (
    <ModelSelector
      groups={choice.groups}
      value={choice.selectedId}
      label={choice.label}
      align={align}
      disabled={disabled || !!choice.loading}
      unavailable={!!choice.unresolved}
      pending={choice.pending}
      className={
        compact
          ? 'min-w-0 shrink max-w-28 @max-[420px]:max-w-[92px] @max-[360px]:max-w-[76px]'
          : 'min-w-0 shrink max-w-44 @max-[420px]:max-w-[120px] @max-[360px]:max-w-[100px]'
      }
      onValueChange={id => void choice.onChoose(id)}
      notice={
        choice.error && (
          <div role="alert" className="border-b border-border p-2 text-xs text-destructive">
            {choice.error}
            {choice.unresolved && choice.onRetry && (
              <button type="button" className="ml-2 underline" onClick={() => void choice.onRetry?.()}>
                重试切换
              </button>
            )}
          </div>
        )
      }
    />
  );
}
