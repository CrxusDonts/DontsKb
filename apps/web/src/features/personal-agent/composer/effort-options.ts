import type { BackendComponents } from '@dontskb/api-client';

export type ReasoningEffort = NonNullable<
  BackendComponents['schemas']['AgentUpdateReasoningEffortRequest']['reasoningEffort']
>;

export type SupportedEffortsSource = NonNullable<
  BackendComponents['schemas']['AgentModelProfile']['supportedEffortsSource']
>;

export type GeminiThinkingMode = 'thinking_level' | 'thinking_budget' | 'unsupported';

export const EFFORT_AUTO_VALUE = '__auto__' as const;

export const CANONICAL_EFFORTS: readonly ReasoningEffort[] = [
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
];

const CANONICAL_EFFORT_SET = new Set<string>(CANONICAL_EFFORTS);

export const EFFORT_SHORT_LABELS: Readonly<Record<ReasoningEffort, string>> = {
  none: '无',
  minimal: '极低',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '极高',
  max: '极限',
};

export const EFFORT_DESCRIPTIONS: Readonly<Record<ReasoningEffort, string>> = {
  none: '关闭扩展思考，最快响应',
  minimal: '极少思考，极速响应',
  low: '轻量思考，响应更快',
  medium: '速度与深度均衡',
  high: '深度分析与复杂任务',
  xhigh: '最大推理深度与耗时',
  max: '最高推理上限',
};

export interface EffortPreset {
  id: 'auto' | 'standard' | 'extended' | 'with-none';
  label: string;
  efforts: readonly ReasoningEffort[];
}

export const EFFORT_PRESETS: readonly EffortPreset[] = [
  { id: 'auto', label: '恢复自动', efforts: [] },
  { id: 'standard', label: '低 / 中 / 高', efforts: ['low', 'medium', 'high'] },
  { id: 'extended', label: '低 / 中 / 高 / 极高', efforts: ['low', 'medium', 'high', 'xhigh'] },
  { id: 'with-none', label: '无 / 低 / 中 / 高', efforts: ['none', 'low', 'medium', 'high'] },
];

export function normalizeEffort(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const trimmed = raw.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : null;
}

export function isCanonicalEffort(raw: string | null | undefined): raw is ReasoningEffort {
  const normalized = normalizeEffort(raw);
  return normalized !== null && CANONICAL_EFFORT_SET.has(normalized);
}

export function canonicalizeEfforts(efforts: readonly string[] | null | undefined): string[] {
  if (!efforts || efforts.length === 0) return [];
  const normalized = new Set<string>();
  for (const item of efforts) {
    const value = normalizeEffort(item);
    if (value) normalized.add(value);
  }
  const ordered: string[] = [];
  for (const canonical of CANONICAL_EFFORTS) {
    if (normalized.has(canonical)) ordered.push(canonical);
  }
  for (const extra of normalized) {
    if (!CANONICAL_EFFORT_SET.has(extra)) ordered.push(extra);
  }
  return ordered;
}

export function effortShortLabel(effort: string | null | undefined): string {
  const normalized = normalizeEffort(effort);
  if (!normalized) return '自动';
  if (isCanonicalEffort(normalized)) return EFFORT_SHORT_LABELS[normalized];
  return normalized;
}

export function effortDescription(effort: string | null | undefined): string | null {
  const normalized = normalizeEffort(effort);
  if (!normalized || !isCanonicalEffort(normalized)) return null;
  return EFFORT_DESCRIPTIONS[normalized];
}

export function effortStatusDescription(
  sessionEffort: string | null | undefined,
  modelDefaultEffort: string | null | undefined,
  supportedEfforts: readonly string[],
): string {
  const supported = canonicalizeEfforts(supportedEfforts);
  const normalizedSession = normalizeEffort(sessionEffort);
  if (normalizedSession && supported.includes(normalizedSession)) {
    return effortDescription(normalizedSession) ?? normalizedSession;
  }
  const normalizedDefault = normalizeEffort(modelDefaultEffort);
  if (normalizedDefault && supported.includes(normalizedDefault)) {
    return `跟随默认 (${effortShortLabel(normalizedDefault)})`;
  }
  return '由模型自动决定';
}

export interface EffectiveEffortState {
  supported: string[];
  effectiveEffort: string | null;
  isOverride: boolean;
  selectedSegmentValue: string;
  statusDescription: string;
}

export function resolveEffectiveEffort(
  sessionEffort: string | null | undefined,
  modelDefaultEffort: string | null | undefined,
  supportedEfforts: readonly string[] | null | undefined,
): EffectiveEffortState {
  const supported = canonicalizeEfforts(supportedEfforts);
  const normalizedSession = normalizeEffort(sessionEffort);
  const normalizedDefault = normalizeEffort(modelDefaultEffort);
  const validSession = normalizedSession && supported.includes(normalizedSession) ? normalizedSession : null;
  const validDefault = normalizedDefault && supported.includes(normalizedDefault) ? normalizedDefault : null;
  const effectiveEffort = validSession ?? validDefault;
  const isOverride = validSession !== null && validSession !== validDefault;
  const selectedSegmentValue = validSession ?? EFFORT_AUTO_VALUE;
  const statusDescription = effortStatusDescription(validSession, validDefault, supported);
  return {
    supported,
    effectiveEffort,
    isOverride,
    selectedSegmentValue,
    statusDescription,
  };
}

// Local preview inference strictly mirroring backend ModelReasoningEffortPolicy.java.

const LOW_MEDIUM_HIGH: readonly ReasoningEffort[] = ['low', 'medium', 'high'];
const MEDIUM_HIGH_XHIGH: readonly ReasoningEffort[] = ['medium', 'high', 'xhigh'];
const LOW_MEDIUM_HIGH_XHIGH: readonly ReasoningEffort[] = ['low', 'medium', 'high', 'xhigh'];
const MINIMAL_TO_HIGH: readonly ReasoningEffort[] = ['minimal', 'low', 'medium', 'high'];
const NONE_LOW_MEDIUM_HIGH: readonly ReasoningEffort[] = ['none', 'low', 'medium', 'high'];

const GEMINI_LEVEL_ALLOWED: readonly ReasoningEffort[] = ['minimal', 'low', 'medium', 'high', 'xhigh'];
const GEMINI_FLASH_BUDGET_ALLOWED: readonly ReasoningEffort[] = ['none', 'minimal', 'low', 'medium', 'high'];

const VARIANT_SUFFIX = /:[a-z0-9_-]+$/;
const RELEASE_SUFFIX =
  /(?:-20\d{2}-\d{2}-\d{2}|-20\d{6}|-(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])|-latest|-preview|-exp)$/;
const HYPHEN_VERSION = /(?<=\d)-(?=\d)/g;

const EXCLUDED_CONTAINS = [
  '-image',
  '-tts',
  '-audio',
  '-live',
  '-realtime',
  '-transcribe',
  '-embed',
  '-moderation',
  '-vl-ocr',
  'nano-banana',
  '-instruct',
] as const;

const EXCLUDED_PREFIXES = [
  'gemini-omni-',
  'gpt-4o',
  'gpt-4.1',
  'gpt-4-',
  'gpt-3.5',
  'gpt-5.2-chat',
  'gpt-chat-latest',
  'o1-mini',
  'o1-preview',
  'gemini-1.',
  'gemini-2.0-',
  'claude-3-',
  'claude-3.5-',
  'deepseek-v2',
  'deepseek-coder',
  'qwen2',
  'qwen-2',
] as const;

const EXCLUDED_EXACT_BARE = new Set(['deepseek-chat', 'deepseek-chat-v3-0324', 'deepseek-chat-v3.1']);

const OPENAI_PRO_PATTERN = /^gpt-(?:5\.[2-9]\d*|[6-9](?:\.\d+)?)(?:-[a-z0-9.]+)*-pro(?:$|[^a-z0-9])/;
const OPENAI_GPT52_PLUS_PATTERN = /^gpt-(?:5\.[2-9]\d*|[6-9])(?:$|[^0-9])/;
const OPENAI_CODENAME_PATTERN = /^gpt-(?:astra|luna|sol|terra|daybreak)-/;
const OPENAI_STANDARD_PATTERN = /^(?:gpt-[5-9]|o3|o4)(?:$|[^0-9])/;

const GEMINI_4_PLUS_PATTERN = /^gemini-(?:[4-9](?:$|[^0-9])|(?:neon|carbon|hydrogen)-latest(?:$|[^a-z0-9]))/;
const GEMINI_3_PATTERN = /^gemini-3(?:$|[^0-9])/;
const GEMINI_25_FLASH_PREFIX = 'gemini-2.5-flash';
const GEMINI_25_PRO_PREFIX = 'gemini-2.5-pro';

const CLAUDE_REASONING_PATTERN =
  /^claude-(?:(?:opus|sonnet|fable|mythos)-4(?:$|[^0-9])|haiku-4\.[5-9](?:$|[^0-9])|[a-z0-9-]+-[5-9](?:$|[^0-9])|(?:opus|sonnet|fable)-latest(?:$|[^a-z0-9]))/;

const DEEPSEEK_REASONING_PREFIXES = [
  'deepseek-r1',
  'deepseek-r2',
  'deepseek-reasoner',
  'deepseek-v3.2',
  'deepseek-v4',
  'deepseek-pro-latest',
  'deepseek-flash-latest',
] as const;

const QWEN_REASONING_PREFIXES = ['qwen3', 'qwen4', 'qwq'] as const;

interface NormalizedModel {
  bare: string;
  dotted: string;
  strippedDotted: string;
}

interface FamilyRule {
  matcher: (model: NormalizedModel) => boolean;
  efforts: readonly ReasoningEffort[];
  geminiMode: GeminiThinkingMode;
}

function startsWithAny(value: string, prefixes: readonly string[]): boolean {
  return prefixes.some(prefix => value.startsWith(prefix));
}

function normalizeModelName(rawModelName: string | null | undefined): NormalizedModel {
  if (!rawModelName || !rawModelName.trim()) {
    return { bare: '', dotted: '', strippedDotted: '' };
  }
  const trimmed = rawModelName.trim().toLowerCase();
  const slash = trimmed.lastIndexOf('/');
  const noProvider = slash >= 0 && slash + 1 < trimmed.length ? trimmed.slice(slash + 1) : trimmed;
  const bare = noProvider.replace(VARIANT_SUFFIX, '');
  if (!bare) {
    return { bare: '', dotted: '', strippedDotted: '' };
  }
  const dotted = bare.replace(HYPHEN_VERSION, '.');
  let stripped = bare;
  for (let i = 0; i < 2; i++) {
    const next = stripped.replace(RELEASE_SUFFIX, '');
    if (next === stripped || !next) break;
    stripped = next;
  }
  const strippedDotted = stripped.replace(HYPHEN_VERSION, '.');
  return { bare, dotted, strippedDotted };
}

function isExcludedModel(model: NormalizedModel): boolean {
  if (
    EXCLUDED_EXACT_BARE.has(model.bare) ||
    EXCLUDED_EXACT_BARE.has(model.dotted) ||
    EXCLUDED_EXACT_BARE.has(model.strippedDotted)
  ) {
    return true;
  }
  if (EXCLUDED_CONTAINS.some(keyword => model.dotted.includes(keyword))) {
    return true;
  }
  return startsWithAny(model.dotted, EXCLUDED_PREFIXES);
}

function isOpenAiXhighModel(model: NormalizedModel): boolean {
  const { dotted } = model;
  if (dotted.includes('-mini') || dotted.includes('-nano') || dotted.includes('-chat') || dotted.includes('-image')) {
    return false;
  }
  return (
    OPENAI_GPT52_PLUS_PATTERN.test(dotted) ||
    dotted.startsWith('gpt-5.1-codex-max') ||
    OPENAI_CODENAME_PATTERN.test(dotted)
  );
}

function isOpenAiStandardModel(model: NormalizedModel): boolean {
  const { dotted, strippedDotted } = model;
  return OPENAI_STANDARD_PATTERN.test(dotted) || strippedDotted === 'o1' || dotted.startsWith('o1-pro');
}

function isGemini3FlashLite(model: NormalizedModel): boolean {
  const { dotted } = model;
  return (
    (GEMINI_3_PATTERN.test(dotted) && dotted.includes('-flash-lite')) || dotted.startsWith('gemini-flash-lite-latest')
  );
}

function isGemini3Standard(model: NormalizedModel): boolean {
  const { dotted } = model;
  return (
    GEMINI_3_PATTERN.test(dotted) || dotted.startsWith('gemini-flash-latest') || dotted.startsWith('gemini-pro-latest')
  );
}

const GEMINI_FAMILY_RULES: readonly FamilyRule[] = [
  { matcher: m => GEMINI_4_PLUS_PATTERN.test(m.dotted), efforts: LOW_MEDIUM_HIGH, geminiMode: 'thinking_level' },
  { matcher: isGemini3FlashLite, efforts: MINIMAL_TO_HIGH, geminiMode: 'thinking_level' },
  { matcher: isGemini3Standard, efforts: LOW_MEDIUM_HIGH, geminiMode: 'thinking_level' },
  {
    matcher: m => m.dotted.startsWith(GEMINI_25_FLASH_PREFIX),
    efforts: NONE_LOW_MEDIUM_HIGH,
    geminiMode: 'thinking_budget',
  },
  {
    matcher: m => m.dotted.startsWith(GEMINI_25_PRO_PREFIX),
    efforts: LOW_MEDIUM_HIGH,
    geminiMode: 'thinking_budget',
  },
];

const RESPONSES_FAMILY_RULES: readonly FamilyRule[] = [
  { matcher: m => OPENAI_PRO_PATTERN.test(m.dotted), efforts: MEDIUM_HIGH_XHIGH, geminiMode: 'unsupported' },
  { matcher: isOpenAiXhighModel, efforts: LOW_MEDIUM_HIGH_XHIGH, geminiMode: 'unsupported' },
  { matcher: isOpenAiStandardModel, efforts: LOW_MEDIUM_HIGH, geminiMode: 'unsupported' },
  { matcher: m => CLAUDE_REASONING_PATTERN.test(m.dotted), efforts: LOW_MEDIUM_HIGH, geminiMode: 'unsupported' },
  {
    matcher: m => startsWithAny(m.dotted, DEEPSEEK_REASONING_PREFIXES),
    efforts: LOW_MEDIUM_HIGH,
    geminiMode: 'unsupported',
  },
  {
    matcher: m => startsWithAny(m.dotted, QWEN_REASONING_PREFIXES),
    efforts: LOW_MEDIUM_HIGH,
    geminiMode: 'unsupported',
  },
];

function resolveGeminiMode(model: NormalizedModel): GeminiThinkingMode {
  for (const rule of GEMINI_FAMILY_RULES) {
    if (rule.matcher(model)) return rule.geminiMode;
  }
  return 'unsupported';
}

export function geminiThinkingMode(modelName: string | null | undefined): GeminiThinkingMode {
  const normalized = normalizeModelName(modelName);
  if (!normalized.bare || isExcludedModel(normalized)) return 'unsupported';
  return resolveGeminiMode(normalized);
}

export function allowedEffortsForModel(
  apiStyle: string | null | undefined,
  modelName: string | null | undefined,
): ReasoningEffort[] {
  const style = (apiStyle ?? '').trim().toLowerCase();
  if (style === 'responses') return [...CANONICAL_EFFORTS];
  if (style !== 'gemini') return [];
  const normalized = normalizeModelName(modelName);
  if (!normalized.bare || isExcludedModel(normalized)) return [];
  const mode = resolveGeminiMode(normalized);
  if (mode === 'thinking_level') return [...GEMINI_LEVEL_ALLOWED];
  if (mode === 'thinking_budget') {
    return normalized.dotted.startsWith(GEMINI_25_FLASH_PREFIX)
      ? [...GEMINI_FLASH_BUDGET_ALLOWED]
      : [...LOW_MEDIUM_HIGH];
  }
  return [];
}

export interface ResolvedEffortPreview {
  efforts: string[];
  source: SupportedEffortsSource;
  geminiMode: GeminiThinkingMode;
  allowedEfforts: ReasoningEffort[];
  explicitlyExcluded: boolean;
}

export function previewModelEfforts(
  apiStyle: string | null | undefined,
  modelName: string | null | undefined,
  configuredSupportedEfforts?: readonly string[] | null | undefined,
): ResolvedEffortPreview {
  const style = (apiStyle ?? '').trim().toLowerCase();
  const normalized = normalizeModelName(modelName);
  const explicitlyExcluded = Boolean(normalized.bare) && isExcludedModel(normalized);
  const geminiMode: GeminiThinkingMode =
    !normalized.bare || explicitlyExcluded ? 'unsupported' : resolveGeminiMode(normalized);
  const allowedEfforts = allowedEffortsForModel(style, modelName);

  const configured = canonicalizeEfforts(configuredSupportedEfforts);
  if (configured.length > 0) {
    return {
      efforts: configured,
      source: 'configured',
      geminiMode,
      allowedEfforts,
      explicitlyExcluded,
    };
  }
  if (!normalized.bare || explicitlyExcluded) {
    return {
      efforts: [],
      source: 'none',
      geminiMode: 'unsupported',
      allowedEfforts,
      explicitlyExcluded,
    };
  }
  if (style === 'gemini' || style === 'responses') {
    for (const rule of GEMINI_FAMILY_RULES) {
      if (rule.matcher(normalized)) {
        return {
          efforts: [...rule.efforts],
          source: 'inferred',
          geminiMode: rule.geminiMode,
          allowedEfforts,
          explicitlyExcluded,
        };
      }
    }
  }
  if (style === 'responses') {
    for (const rule of RESPONSES_FAMILY_RULES) {
      if (rule.matcher(normalized)) {
        return {
          efforts: [...rule.efforts],
          source: 'inferred',
          geminiMode: rule.geminiMode,
          allowedEfforts,
          explicitlyExcluded,
        };
      }
    }
  }
  return {
    efforts: [],
    source: 'none',
    geminiMode,
    allowedEfforts,
    explicitlyExcluded,
  };
}
