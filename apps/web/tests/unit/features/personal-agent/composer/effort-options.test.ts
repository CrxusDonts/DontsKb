import { describe, expect, it } from 'vitest';
import {
  allowedEffortsForModel,
  CANONICAL_EFFORTS,
  canonicalizeEfforts,
  EFFORT_AUTO_VALUE,
  EFFORT_PRESETS,
  effortShortLabel,
  effortStatusDescription,
  geminiThinkingMode,
  previewModelEfforts,
  resolveEffectiveEffort,
} from '../../../../../src/features/personal-agent/composer/effort-options';

describe('effort-options vocabulary & ordering', () => {
  it('exposes canonical order, short Chinese labels, and presets', () => {
    expect(CANONICAL_EFFORTS).toEqual(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']);
    expect(CANONICAL_EFFORTS.map(effortShortLabel)).toEqual(['无', '极低', '低', '中', '高', '极高', '极限']);
    expect(effortShortLabel(null)).toBe('自动');
    expect(effortShortLabel(undefined)).toBe('自动');
    expect(EFFORT_PRESETS.map(p => p.label)).toEqual([
      '恢复自动',
      '低 / 中 / 高',
      '低 / 中 / 高 / 极高',
      '无 / 低 / 中 / 高',
    ]);
    expect(canonicalizeEfforts([' HIGH ', 'low', 'xhigh', 'low', 'none'])).toEqual(['none', 'low', 'high', 'xhigh']);
  });

  it('resolves effective effort, override highlight flag, and status description accurately', () => {
    const followingDefault = resolveEffectiveEffort(null, 'high', ['low', 'medium', 'high']);
    expect(followingDefault).toEqual({
      supported: ['low', 'medium', 'high'],
      effectiveEffort: 'high',
      isOverride: false,
      selectedSegmentValue: EFFORT_AUTO_VALUE,
      statusDescription: '跟随默认 (高)',
    });

    const explicitSameAsDefault = resolveEffectiveEffort('high', 'high', ['low', 'medium', 'high']);
    expect(explicitSameAsDefault.effectiveEffort).toBe('high');
    expect(explicitSameAsDefault.isOverride).toBe(false);
    expect(explicitSameAsDefault.selectedSegmentValue).toBe('high');
    expect(explicitSameAsDefault.statusDescription).toBe('深度分析与复杂任务');

    const overridden = resolveEffectiveEffort('xhigh', 'medium', ['low', 'medium', 'high', 'xhigh']);
    expect(overridden.effectiveEffort).toBe('xhigh');
    expect(overridden.isOverride).toBe(true);
    expect(overridden.selectedSegmentValue).toBe('xhigh');
    expect(overridden.statusDescription).toBe('最大推理深度与耗时');

    const fullyAuto = resolveEffectiveEffort(null, null, ['low', 'medium', 'high']);
    expect(fullyAuto.effectiveEffort).toBeNull();
    expect(fullyAuto.isOverride).toBe(false);
    expect(fullyAuto.selectedSegmentValue).toBe(EFFORT_AUTO_VALUE);
    expect(fullyAuto.statusDescription).toBe('由模型自动决定');

    // Incompatible session override falls back to model default and selects auto segment
    const incompatible = resolveEffectiveEffort('xhigh', 'medium', ['low', 'medium', 'high']);
    expect(incompatible.effectiveEffort).toBe('medium');
    expect(incompatible.isOverride).toBe(false);
    expect(incompatible.selectedSegmentValue).toBe(EFFORT_AUTO_VALUE);
    expect(effortStatusDescription('xhigh', 'medium', ['low', 'medium', 'high'])).toBe('跟随默认 (中)');
  });
});

describe('effort-options local preview inference (mirrors ModelReasoningEffortPolicy)', () => {
  it('infers supported efforts across OpenAI, Gemini, Claude, DeepSeek, and Qwen families', () => {
    expect(previewModelEfforts('responses', 'gpt-5.4-pro')).toMatchObject({
      efforts: ['medium', 'high', 'xhigh'],
      source: 'inferred',
    });
    expect(previewModelEfforts('responses', 'openai/gpt-5-4:free')).toMatchObject({
      efforts: ['low', 'medium', 'high', 'xhigh'],
      source: 'inferred',
    });
    expect(previewModelEfforts('responses', 'gpt-5-mini-2026-03-01')).toMatchObject({
      efforts: ['low', 'medium', 'high'],
      source: 'inferred',
    });
    expect(previewModelEfforts('responses', 'o1-2025-12-01')).toMatchObject({
      efforts: ['low', 'medium', 'high'],
      source: 'inferred',
    });
    expect(previewModelEfforts('gemini', 'google/gemini-4-neon')).toMatchObject({
      efforts: ['low', 'medium', 'high'],
      source: 'inferred',
      geminiMode: 'thinking_level',
      allowedEfforts: ['minimal', 'low', 'medium', 'high', 'xhigh'],
    });
    expect(previewModelEfforts('gemini', 'gemini-3.1-flash-lite-preview')).toMatchObject({
      efforts: ['minimal', 'low', 'medium', 'high'],
      source: 'inferred',
      geminiMode: 'thinking_level',
    });
    expect(previewModelEfforts('gemini', 'gemini-2.5-flash')).toMatchObject({
      efforts: ['none', 'low', 'medium', 'high'],
      source: 'inferred',
      geminiMode: 'thinking_budget',
      allowedEfforts: ['none', 'minimal', 'low', 'medium', 'high'],
    });
    expect(previewModelEfforts('gemini', 'gemini-2.5-pro')).toMatchObject({
      efforts: ['low', 'medium', 'high'],
      source: 'inferred',
      geminiMode: 'thinking_budget',
      allowedEfforts: ['low', 'medium', 'high'],
    });
    expect(previewModelEfforts('responses', 'claude-sonnet-4-6')).toMatchObject({
      efforts: ['low', 'medium', 'high'],
      source: 'inferred',
    });
    expect(previewModelEfforts('responses', 'deepseek-r1')).toMatchObject({
      efforts: ['low', 'medium', 'high'],
      source: 'inferred',
    });
    expect(previewModelEfforts('responses', 'qwen3-235b')).toMatchObject({
      efforts: ['low', 'medium', 'high'],
      source: 'inferred',
    });
  });

  it('excludes non-reasoning models and leaves unknown models empty', () => {
    for (const excluded of [
      'gpt-4o',
      'gpt-4.1',
      'o1-mini',
      'gemini-2.0-flash',
      'gemini-2.5-flash-image',
      'deepseek-chat',
      'qwen3-instruct',
    ]) {
      const style = excluded.startsWith('gemini-') ? 'gemini' : 'responses';
      expect(previewModelEfforts(style, excluded)).toMatchObject({
        efforts: [],
        source: 'none',
        explicitlyExcluded: true,
      });
    }

    expect(geminiThinkingMode('gemini-2.0-flash')).toBe('unsupported');
    expect(allowedEffortsForModel('gemini', 'gemini-2.0-flash')).toEqual([]);
    expect(allowedEffortsForModel('gemini', 'gemini-2.5-flash-image')).toEqual([]);
    expect(allowedEffortsForModel('responses', 'custom-private-model')).toEqual([...CANONICAL_EFFORTS]);
    expect(previewModelEfforts('responses', 'custom-private-model')).toMatchObject({
      efforts: [],
      source: 'none',
      explicitlyExcluded: false,
    });
    expect(previewModelEfforts('responses', 'custom-private-model', ['high', 'low'])).toMatchObject({
      efforts: ['low', 'high'],
      source: 'configured',
    });
  });
});
