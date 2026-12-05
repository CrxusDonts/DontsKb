import { cn } from '@dontskb/ui/kit/cn';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { Spinner } from '@dontskb/ui/kit/spinner';
import type { AgentModelProvider, ModelProfile } from '../../settings/model-profiles-api';
import { type ModelGroup, ModelSelector } from '../cuelark/model-selector';
import { EFFORT_AUTO_VALUE, effortShortLabel, type ReasoningEffort, resolveEffectiveEffort } from './effort-options';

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
  effectiveSupportedEfforts?: readonly string[] | undefined;
  modelDefaultEffort?: string | null | undefined;
  sessionEffort?: ReasoningEffort | null | undefined;
  onChooseEffort?: ((next: ReasoningEffort | null) => Promise<unknown>) | undefined;
  effortPending?: boolean | undefined;
  effortError?: string | null | undefined;
  hasReasoningModels?: boolean | undefined;
  keepOpenOnSelect?: boolean | undefined;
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
  const effortState = resolveEffectiveEffort(
    choice.sessionEffort,
    choice.modelDefaultEffort,
    choice.effectiveSupportedEfforts,
  );
  const supportsEffortPicker = effortState.supported.length >= 2;
  const showTriggerSuffix = supportsEffortPicker && effortState.effectiveEffort !== null;
  const shortEffort = effortState.effectiveEffort ? effortShortLabel(effortState.effectiveEffort) : null;

  const fullTitle = supportsEffortPicker ? `${choice.label} · 思考强度：${shortEffort ?? '自动'}` : choice.label;
  const ariaLabel = supportsEffortPicker
    ? `选择会话模型，当前 ${choice.label} · 思考强度 ${shortEffort ?? '自动'}`
    : '选择会话模型';

  const effortDisabled =
    disabled ||
    Boolean(choice.loading) ||
    Boolean(choice.pending) ||
    Boolean(choice.effortPending) ||
    !choice.onChooseEffort;

  const segmentOptions = [
    { value: EFFORT_AUTO_VALUE, label: '自动', disabled: effortDisabled },
    ...effortState.supported.map(effort => ({
      value: effort,
      label: effortShortLabel(effort),
      disabled: effortDisabled,
    })),
  ];
  const overflowSegments = segmentOptions.length > 5;

  const keepOpenOnSelect =
    choice.keepOpenOnSelect ??
    (Boolean(choice.onChooseEffort) && (supportsEffortPicker || choice.hasReasoningModels !== false));

  const suffix =
    showTriggerSuffix && shortEffort ? (
      <span
        data-slot="model-effort-suffix"
        data-override={effortState.isOverride ? 'true' : 'false'}
        className={cn(
          'shrink-0 whitespace-nowrap font-medium @max-[320px]:hidden',
          compact && '@max-[360px]:hidden',
          effortState.isOverride ? 'text-kb-amber' : 'text-kb-ink-2',
        )}
      >
        · {shortEffort}
      </span>
    ) : undefined;

  const footer = supportsEffortPicker ? (
    <div data-slot="model-effort-footer" className="grid">
      <div aria-hidden="true" className="h-[0.5px] w-full bg-kb-hairline" />
      <div className="grid gap-2 px-3 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="flex shrink-0 items-center gap-1.5 text-[11.5px] font-medium text-kb-ink-2">
            <span>思考强度</span>
            {choice.effortPending ? <Spinner className="size-3" /> : null}
          </span>
          <span
            data-slot="model-effort-status"
            className="min-w-0 truncate text-right text-[11px] text-kb-ink-2"
            title={effortState.statusDescription}
          >
            {effortState.statusDescription}
          </span>
        </div>
        <div className={cn('min-w-0', overflowSegments && 'overflow-x-auto')}>
          <Segmented
            aria-label="思考强度"
            size="sm"
            fullWidth={!overflowSegments}
            value={effortState.selectedSegmentValue}
            options={segmentOptions}
            className={cn('[&_[data-slot=segmented-item]]:px-2', overflowSegments && 'min-w-full w-max')}
            onValueChange={next => {
              if (effortDisabled || !choice.onChooseEffort) return;
              const resolved = next === EFFORT_AUTO_VALUE ? null : (next as ReasoningEffort);
              if (resolved === (choice.sessionEffort ?? null)) return;
              void choice.onChooseEffort(resolved);
            }}
          />
        </div>
        {choice.effortError ? (
          <p role="alert" className="m-0 text-[11px] leading-4 text-kb-danger">
            {choice.effortError}
          </p>
        ) : null}
      </div>
    </div>
  ) : undefined;

  return (
    <ModelSelector
      groups={choice.groups}
      value={choice.selectedId}
      label={choice.label}
      title={fullTitle}
      ariaLabel={ariaLabel}
      suffix={suffix}
      footer={footer}
      keepOpenOnSelect={keepOpenOnSelect}
      align={align}
      disabled={disabled || !!choice.loading}
      unavailable={!!choice.unresolved}
      pending={choice.pending}
      labelClassName={
        showTriggerSuffix ? (compact ? '@max-[380px]:max-w-[60px]' : '@max-[380px]:max-w-[76px]') : undefined
      }
      className={
        showTriggerSuffix
          ? compact
            ? 'min-w-0 shrink max-w-36 @max-[420px]:max-w-[116px] @max-[380px]:max-w-[104px] @max-[380px]:px-1.5 @max-[320px]:max-w-[76px]'
            : 'min-w-0 shrink max-w-52 @max-[420px]:max-w-[152px] @max-[380px]:max-w-[132px] @max-[380px]:px-1.5 @max-[320px]:max-w-[96px]'
          : compact
            ? 'min-w-0 shrink max-w-28 @max-[420px]:max-w-[92px] @max-[380px]:px-1.5 @max-[360px]:max-w-[76px]'
            : 'min-w-0 shrink max-w-44 @max-[420px]:max-w-[120px] @max-[380px]:px-1.5 @max-[360px]:max-w-[100px]'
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
