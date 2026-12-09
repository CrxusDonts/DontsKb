import { cn } from '@dontskb/ui/kit/cn';
import { Input } from '@dontskb/ui/kit/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import { Switch } from '@dontskb/ui/kit/switch';
import { ChevronRight } from 'lucide-react';
import {
  EFFORT_AUTO_VALUE,
  type EffortPreset,
  effortShortLabel,
  type ReasoningEffort,
} from '../personal-agent/composer/effort-options';
import { useSelectImeGuard, validateContextWindow } from './model-profile-form-utils';
import { SettingsGroup, SettingsRow } from './settings-layout';

export function ModelProfileAdvancedSection({
  id,
  inputDisabled,
  geminiUnsupported,
  enabled,
  onEnabledChange,
  summary,
  onSummaryChange,
  customSupportedEfforts,
  effectiveEfforts,
  allowedEfforts,
  availablePresets,
  onApplyPreset,
  onToggleEffortChip,
  effectiveDefaultEffort,
  onDefaultEffortChange,
  vision,
  onVisionChange,
  maxTokens,
  effectiveDefaultMaxOutputTokens,
  onMaxTokensChange,
  contextWindow,
  onContextWindowChange,
  timeout,
  onTimeoutChange,
  hasInvalidError,
}: {
  id: string;
  inputDisabled: boolean;
  geminiUnsupported: boolean;
  enabled: boolean;
  onEnabledChange: (value: boolean) => void;
  summary: boolean;
  onSummaryChange: (value: boolean) => void;
  customSupportedEfforts: readonly string[];
  effectiveEfforts: readonly string[];
  allowedEfforts: readonly ReasoningEffort[];
  availablePresets: readonly EffortPreset[];
  onApplyPreset: (efforts: readonly ReasoningEffort[]) => void;
  onToggleEffortChip: (effort: ReasoningEffort) => void;
  effectiveDefaultEffort: string;
  onDefaultEffortChange: (value: string) => void;
  vision: string;
  onVisionChange: (value: string) => void;
  maxTokens: string;
  effectiveDefaultMaxOutputTokens?: number | null;
  onMaxTokensChange: (value: string) => void;
  contextWindow: string;
  onContextWindowChange: (value: string) => void;
  timeout: number;
  onTimeoutChange: (value: number) => void;
  hasInvalidError: boolean;
}) {
  const selectGuard = useSelectImeGuard();

  return (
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
                onCheckedChange={onEnabledChange}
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
                onCheckedChange={onSummaryChange}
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
                        onClick={() => onApplyPreset(preset.efforts)}
                        className={cn(
                          'inline-flex h-7 cursor-pointer items-center rounded-full border-0 px-3 text-[13px] font-medium transition-colors duration-(--kb-dur-fast) disabled:cursor-not-allowed disabled:opacity-45',
                          active ? 'bg-kb-accent-soft text-kb-accent-fg' : 'bg-kb-well text-kb-ink-2 hover:text-kb-ink',
                        )}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
                <div role="group" aria-label="自定义思考强度档位" className="flex flex-wrap items-center gap-1.5">
                  {allowedEfforts.map(item => {
                    const active = effectiveEfforts.includes(item);
                    return (
                      <button
                        key={item}
                        type="button"
                        data-effort={item}
                        disabled={inputDisabled}
                        aria-pressed={active}
                        title={item}
                        onClick={() => onToggleEffortChip(item)}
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
              onValueChange={value => onDefaultEffortChange(value === EFFORT_AUTO_VALUE ? '' : value)}
            >
              <SelectTrigger
                id={`${id}-effort`}
                aria-label="默认思考强度"
                className="w-full max-w-[240px]"
                {...selectGuard.triggerProps}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent {...selectGuard.contentProps}>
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
            <Select value={vision} disabled={inputDisabled} onValueChange={onVisionChange}>
              <SelectTrigger id={`${id}-vision`} className="w-full max-w-[240px]" {...selectGuard.triggerProps}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent {...selectGuard.contentProps}>
                <SelectItem value="unknown">未知</SelectItem>
                <SelectItem value="supported">支持</SelectItem>
                <SelectItem value="unsupported">不支持</SelectItem>
              </SelectContent>
            </Select>
          </SettingsRow>
          <SettingsRow
            label="最大输出 token"
            htmlFor={`${id}-tokens`}
            description={
              effectiveDefaultMaxOutputTokens != null
                ? `留空时按模型目录自动推断（上限 65,536；当前生效默认 ${effectiveDefaultMaxOutputTokens.toLocaleString('en-US')}）`
                : '留空时按模型目录自动推断（上限 65,536）'
            }
          >
            <Input
              id={`${id}-tokens`}
              type="number"
              min={1}
              placeholder={
                effectiveDefaultMaxOutputTokens != null
                  ? `自动（当前默认 ${effectiveDefaultMaxOutputTokens.toLocaleString('en-US')}）`
                  : '自动（按模型目录推断）'
              }
              value={maxTokens}
              disabled={inputDisabled}
              onChange={e => onMaxTokensChange(e.target.value)}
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
                hasInvalidError && validateContextWindow(contextWindow, maxTokens) !== null ? true : undefined
              }
              value={contextWindow}
              disabled={inputDisabled}
              onChange={e => onContextWindowChange(e.target.value)}
            />
          </SettingsRow>
          <SettingsRow label="请求超时（秒）" htmlFor={`${id}-timeout`}>
            <Input
              id={`${id}-timeout`}
              type="number"
              min={1}
              value={timeout}
              disabled={inputDisabled}
              onChange={e => onTimeoutChange(Number(e.target.value))}
            />
          </SettingsRow>
        </SettingsGroup>
      </div>
    </details>
  );
}
