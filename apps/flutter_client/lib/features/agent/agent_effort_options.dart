import 'package:flutter/foundation.dart';

/// Canonical reasoning effort wire values in ascending order.
const agentEffortOrder = <String>[
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
];

const agentEffortSourceConfigured = 'configured';
const agentEffortSourceInferred = 'inferred';
const agentEffortSourceNone = 'none';

const agentEffortAutoLabel = '自动';

const _lowMediumHigh = <String>['low', 'medium', 'high'];
const _mediumHighXhigh = <String>['medium', 'high', 'xhigh'];
const _lowMediumHighXhigh = <String>['low', 'medium', 'high', 'xhigh'];
const _minimalToHigh = <String>['minimal', 'low', 'medium', 'high'];
const _noneLowMediumHigh = <String>['none', 'low', 'medium', 'high'];

const _geminiLevelAllowed = <String>[
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
];
const _geminiFlashBudgetAllowed = <String>[
  'none',
  'minimal',
  'low',
  'medium',
  'high',
];

/// Native Google Gemini ThinkingConfig protocol mode mirroring backend
/// `ModelReasoningEffortPolicy.GeminiThinkingMode`.
enum AgentGeminiThinkingMode { thinkingLevel, thinkingBudget, unsupported }

/// Result of 3-tier reasoning effort resolution (`configured` | `inferred` | `none`).
@immutable
class AgentResolvedEfforts {
  const AgentResolvedEfforts({
    required this.efforts,
    required this.source,
    required this.geminiMode,
  });

  final List<String> efforts;
  final String source;
  final AgentGeminiThinkingMode geminiMode;
}

/// 1-click preset chip group for Model Settings.
@immutable
class AgentEffortPreset {
  const AgentEffortPreset({
    required this.id,
    required this.label,
    required this.efforts,
    this.isAuto = false,
  });

  final String id;
  final String label;
  final List<String> efforts;
  final bool isAuto;
}

const agentEffortPresets = <AgentEffortPreset>[
  AgentEffortPreset(
    id: 'auto',
    label: '恢复自动',
    efforts: <String>[],
    isAuto: true,
  ),
  AgentEffortPreset(
    id: 'lmh',
    label: '低 / 中 / 高',
    efforts: <String>['low', 'medium', 'high'],
  ),
  AgentEffortPreset(
    id: 'lmhx',
    label: '低 / 中 / 高 / 极高',
    efforts: <String>['low', 'medium', 'high', 'xhigh'],
  ),
  AgentEffortPreset(
    id: 'nlmh',
    label: '无 / 低 / 中 / 高',
    efforts: <String>['none', 'low', 'medium', 'high'],
  ),
];

/// Normalizes a single effort token; returns `null` if null or blank.
String? normalizeAgentEffort(String? raw) {
  if (raw == null) return null;
  final trimmed = raw.trim().toLowerCase();
  return trimmed.isEmpty ? null : trimmed;
}

/// Returns `true` when [raw] matches one of the 7 canonical wire effort values.
bool isCanonicalAgentEffort(String? raw) {
  final normalized = normalizeAgentEffort(raw);
  return normalized != null && agentEffortOrder.contains(normalized);
}

/// Deduplicates, lowercases, and sorts effort values in canonical order.
List<String> canonicalizeAgentEfforts(Iterable<Object?>? rawEfforts) {
  if (rawEfforts == null) return const <String>[];
  final seen = <String>{};
  for (final item in rawEfforts) {
    if (item is! String) continue;
    final normalized = normalizeAgentEffort(item);
    if (normalized != null) seen.add(normalized);
  }
  if (seen.isEmpty) return const <String>[];
  final ordered = <String>[
    for (final canonical in agentEffortOrder)
      if (seen.contains(canonical)) canonical,
    for (final extra in seen)
      if (!agentEffortOrder.contains(extra)) extra,
  ];
  return List<String>.unmodifiable(ordered);
}

/// Short Chinese label for segmented options and trigger suffix (§3.2).
String agentEffortShortLabel(String? effort) {
  final normalized = normalizeAgentEffort(effort);
  if (normalized == null) return agentEffortAutoLabel;
  return switch (normalized) {
    'none' => '无',
    'minimal' => '极低',
    'low' => '低',
    'medium' => '中',
    'high' => '高',
    'xhigh' => '极高',
    'max' => '极限',
    _ => normalized,
  };
}

/// Right-aligned status meaning shown in the unified model/effort footer (§3.2).
String agentEffortMeaning(String? sessionEffort, {String? modelDefaultEffort}) {
  final normalized = normalizeAgentEffort(sessionEffort);
  if (normalized == null) {
    final defaultNormalized = normalizeAgentEffort(modelDefaultEffort);
    if (defaultNormalized != null) {
      return '跟随默认 (${agentEffortShortLabel(defaultNormalized)})';
    }
    return '由模型自动决定';
  }
  return switch (normalized) {
    'none' => '关闭扩展思考，最快响应',
    'minimal' => '极少思考，极速响应',
    'low' => '轻量思考，响应更快',
    'medium' => '速度与深度均衡',
    'high' => '深度分析与复杂任务',
    'xhigh' => '最大推理深度与耗时',
    'max' => '最高推理上限',
    _ => normalized,
  };
}

final _variantSuffix = RegExp(r':[a-z0-9_-]+$');
final _releaseSuffix = RegExp(
  r'(?:-20\d{2}-\d{2}-\d{2}|-20\d{6}|-(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])|-latest|-preview|-exp)$',
);
final _hyphenVersion = RegExp(r'(?<=\d)-(?=\d)');

const _excludedContains = <String>[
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
];

const _excludedPrefixes = <String>[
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
];

const _excludedExactBare = <String>{
  'deepseek-chat',
  'deepseek-chat-v3-0324',
  'deepseek-chat-v3.1',
};

final _openAiProPattern = RegExp(
  r'^gpt-(?:5\.[2-9]\d*|[6-9](?:\.\d+)?)(?:-[a-z0-9.]+)*-pro(?:$|[^a-z0-9])',
);
final _openAiGpt52PlusPattern = RegExp(
  r'^gpt-(?:5\.[2-9]\d*|[6-9])(?:$|[^0-9])',
);
final _openAiCodenamePattern = RegExp(
  r'^gpt-(?:astra|luna|sol|terra|daybreak)-',
);
final _openAiStandardPattern = RegExp(r'^(?:gpt-[5-9]|o3|o4)(?:$|[^0-9])');
final _gemini4PlusPattern = RegExp(
  r'^gemini-(?:[4-9](?:$|[^0-9])|(?:neon|carbon|hydrogen)-latest(?:$|[^a-z0-9]))',
);
final _gemini3Pattern = RegExp(r'^gemini-3(?:$|[^0-9])');
const _gemini25FlashPrefix = 'gemini-2.5-flash';
const _gemini25ProPrefix = 'gemini-2.5-pro';
final _claudeReasoningPattern = RegExp(
  r'^claude-(?:(?:opus|sonnet|fable|mythos)-4(?:$|[^0-9])'
  r'|haiku-4\.[5-9](?:$|[^0-9])'
  r'|[a-z0-9-]+-[5-9](?:$|[^0-9])'
  r'|(?:opus|sonnet|fable)-latest(?:$|[^a-z0-9]))',
);
const _deepSeekReasoningPrefixes = <String>[
  'deepseek-r1',
  'deepseek-r2',
  'deepseek-reasoner',
  'deepseek-v3.2',
  'deepseek-v4',
  'deepseek-pro-latest',
  'deepseek-flash-latest',
];
const _qwenReasoningPrefixes = <String>['qwen3', 'qwen4', 'qwq'];

class _NormalizedModel {
  const _NormalizedModel(this.bare, this.dotted, this.strippedDotted);

  static const empty = _NormalizedModel('', '', '');

  final String bare;
  final String dotted;
  final String strippedDotted;

  bool get isEmpty => bare.isEmpty;
}

class _FamilyRule {
  const _FamilyRule(this.matcher, this.efforts, this.geminiMode);

  final bool Function(_NormalizedModel) matcher;
  final List<String> efforts;
  final AgentGeminiThinkingMode geminiMode;
}

bool _startsWithAny(String value, List<String> prefixes) {
  for (final prefix in prefixes) {
    if (value.startsWith(prefix)) return true;
  }
  return false;
}

_NormalizedModel _normalizeModelName(String? rawModelName) {
  if (rawModelName == null || rawModelName.trim().isEmpty) {
    return _NormalizedModel.empty;
  }
  final trimmed = rawModelName.trim().toLowerCase();
  final slash = trimmed.lastIndexOf('/');
  final withoutProvider = slash >= 0 && slash + 1 < trimmed.length
      ? trimmed.substring(slash + 1)
      : trimmed;
  final bare = withoutProvider.replaceFirst(_variantSuffix, '');
  if (bare.isEmpty) return _NormalizedModel.empty;
  final dotted = bare.replaceAll(_hyphenVersion, '.');
  var stripped = bare;
  for (var i = 0; i < 2; i++) {
    final next = stripped.replaceFirst(_releaseSuffix, '');
    if (next == stripped || next.isEmpty) break;
    stripped = next;
  }
  final strippedDotted = stripped.replaceAll(_hyphenVersion, '.');
  return _NormalizedModel(bare, dotted, strippedDotted);
}

bool _isExcluded(_NormalizedModel model) {
  if (_excludedExactBare.contains(model.bare) ||
      _excludedExactBare.contains(model.dotted) ||
      _excludedExactBare.contains(model.strippedDotted)) {
    return true;
  }
  for (final keyword in _excludedContains) {
    if (model.dotted.contains(keyword)) return true;
  }
  return _startsWithAny(model.dotted, _excludedPrefixes);
}

bool _isOpenAiXhighModel(_NormalizedModel model) {
  final dotted = model.dotted;
  if (dotted.contains('-mini') ||
      dotted.contains('-nano') ||
      dotted.contains('-chat') ||
      dotted.contains('-image')) {
    return false;
  }
  return _openAiGpt52PlusPattern.hasMatch(dotted) ||
      dotted.startsWith('gpt-5.1-codex-max') ||
      _openAiCodenamePattern.hasMatch(dotted);
}

bool _isOpenAiStandardModel(_NormalizedModel model) {
  final dotted = model.dotted;
  return _openAiStandardPattern.hasMatch(dotted) ||
      model.strippedDotted == 'o1' ||
      dotted.startsWith('o1-pro');
}

bool _isGemini3FlashLite(_NormalizedModel model) {
  final dotted = model.dotted;
  return (_gemini3Pattern.hasMatch(dotted) && dotted.contains('-flash-lite')) ||
      dotted.startsWith('gemini-flash-lite-latest');
}

bool _isGemini3Standard(_NormalizedModel model) {
  final dotted = model.dotted;
  return _gemini3Pattern.hasMatch(dotted) ||
      dotted.startsWith('gemini-flash-latest') ||
      dotted.startsWith('gemini-pro-latest');
}

final _geminiFamilyRules = <_FamilyRule>[
  _FamilyRule(
    (m) => _gemini4PlusPattern.hasMatch(m.dotted),
    _lowMediumHigh,
    AgentGeminiThinkingMode.thinkingLevel,
  ),
  const _FamilyRule(
    _isGemini3FlashLite,
    _minimalToHigh,
    AgentGeminiThinkingMode.thinkingLevel,
  ),
  const _FamilyRule(
    _isGemini3Standard,
    _lowMediumHigh,
    AgentGeminiThinkingMode.thinkingLevel,
  ),
  _FamilyRule(
    (m) => m.dotted.startsWith(_gemini25FlashPrefix),
    _noneLowMediumHigh,
    AgentGeminiThinkingMode.thinkingBudget,
  ),
  _FamilyRule(
    (m) => m.dotted.startsWith(_gemini25ProPrefix),
    _lowMediumHigh,
    AgentGeminiThinkingMode.thinkingBudget,
  ),
];

final _responsesFamilyRules = <_FamilyRule>[
  _FamilyRule(
    (m) => _openAiProPattern.hasMatch(m.dotted),
    _mediumHighXhigh,
    AgentGeminiThinkingMode.unsupported,
  ),
  const _FamilyRule(
    _isOpenAiXhighModel,
    _lowMediumHighXhigh,
    AgentGeminiThinkingMode.unsupported,
  ),
  const _FamilyRule(
    _isOpenAiStandardModel,
    _lowMediumHigh,
    AgentGeminiThinkingMode.unsupported,
  ),
  _FamilyRule(
    (m) => _claudeReasoningPattern.hasMatch(m.dotted),
    _lowMediumHigh,
    AgentGeminiThinkingMode.unsupported,
  ),
  _FamilyRule(
    (m) => _startsWithAny(m.dotted, _deepSeekReasoningPrefixes),
    _lowMediumHigh,
    AgentGeminiThinkingMode.unsupported,
  ),
  _FamilyRule(
    (m) => _startsWithAny(m.dotted, _qwenReasoningPrefixes),
    _lowMediumHigh,
    AgentGeminiThinkingMode.unsupported,
  ),
];

AgentGeminiThinkingMode _geminiModeFor(_NormalizedModel normalized) {
  for (final rule in _geminiFamilyRules) {
    if (rule.matcher(normalized)) return rule.geminiMode;
  }
  return AgentGeminiThinkingMode.unsupported;
}

/// Resolves native Gemini thinking protocol mode for [modelName].
AgentGeminiThinkingMode agentGeminiThinkingMode(String? modelName) {
  final normalized = _normalizeModelName(modelName);
  if (normalized.isEmpty || _isExcluded(normalized)) {
    return AgentGeminiThinkingMode.unsupported;
  }
  return _geminiModeFor(normalized);
}

/// Returns allowed canonical efforts that may be explicitly configured for
/// [apiStyle] and [modelName], mirroring `ModelReasoningEffortPolicy.allowedEfforts`.
List<String> allowedAgentEfforts(String? apiStyle, String? modelName) {
  final style = (apiStyle ?? '').trim().toLowerCase();
  if (style == 'responses') return agentEffortOrder;
  if (style != 'gemini') return const <String>[];
  final normalized = _normalizeModelName(modelName);
  if (normalized.isEmpty || _isExcluded(normalized)) return const <String>[];
  final mode = _geminiModeFor(normalized);
  if (mode == AgentGeminiThinkingMode.thinkingLevel) {
    return _geminiLevelAllowed;
  }
  if (mode == AgentGeminiThinkingMode.thinkingBudget) {
    return normalized.dotted.startsWith(_gemini25FlashPrefix)
        ? _geminiFlashBudgetAllowed
        : _lowMediumHigh;
  }
  return const <String>[];
}

/// Local preview inference mirroring `ModelReasoningEffortPolicy.resolve`.
AgentResolvedEfforts resolveAgentModelEfforts({
  String? apiStyle,
  String? modelName,
  Iterable<Object?>? configuredSupportedEfforts,
}) {
  final normalized = _normalizeModelName(modelName);
  final geminiMode = normalized.isEmpty || _isExcluded(normalized)
      ? AgentGeminiThinkingMode.unsupported
      : _geminiModeFor(normalized);
  final configured = canonicalizeAgentEfforts(configuredSupportedEfforts);
  if (configured.isNotEmpty) {
    return AgentResolvedEfforts(
      efforts: configured,
      source: agentEffortSourceConfigured,
      geminiMode: geminiMode,
    );
  }
  if (normalized.isEmpty || _isExcluded(normalized)) {
    return const AgentResolvedEfforts(
      efforts: <String>[],
      source: agentEffortSourceNone,
      geminiMode: AgentGeminiThinkingMode.unsupported,
    );
  }
  final style = (apiStyle ?? '').trim().toLowerCase();
  if (style == 'gemini' || style == 'responses') {
    for (final rule in _geminiFamilyRules) {
      if (rule.matcher(normalized)) {
        return AgentResolvedEfforts(
          efforts: rule.efforts,
          source: agentEffortSourceInferred,
          geminiMode: rule.geminiMode,
        );
      }
    }
  }
  if (style == 'responses') {
    for (final rule in _responsesFamilyRules) {
      if (rule.matcher(normalized)) {
        return AgentResolvedEfforts(
          efforts: rule.efforts,
          source: agentEffortSourceInferred,
          geminiMode: rule.geminiMode,
        );
      }
    }
  }
  return AgentResolvedEfforts(
    efforts: const <String>[],
    source: agentEffortSourceNone,
    geminiMode: geminiMode,
  );
}

/// Reads server-authoritative `effectiveSupportedEfforts` &
/// `supportedEffortsSource` on a model profile map, falling back gracefully
/// when older snapshots or fixtures omit the derived fields.
({List<String> efforts, String source}) resolveProfileEffectiveEfforts(
  Map<String, dynamic>? profile,
) {
  if (profile == null) {
    return (efforts: const <String>[], source: agentEffortSourceNone);
  }
  final rawEffective = profile['effectiveSupportedEfforts'];
  if (rawEffective is List) {
    final efforts = canonicalizeAgentEfforts(rawEffective);
    final rawSource = profile['supportedEffortsSource'];
    final source = rawSource is String && rawSource.isNotEmpty
        ? rawSource
        : (efforts.isEmpty
              ? agentEffortSourceNone
              : agentEffortSourceConfigured);
    return (efforts: efforts, source: source);
  }
  final rawConfigured = profile['supportedEfforts'];
  final configured = rawConfigured is List
      ? canonicalizeAgentEfforts(rawConfigured)
      : const <String>[];
  if (configured.isNotEmpty) {
    return (efforts: configured, source: agentEffortSourceConfigured);
  }
  final inferred = resolveAgentModelEfforts(
    apiStyle: (profile['providerApiStyle'] as String?) ?? 'responses',
    modelName: profile['modelName'] as String?,
  );
  return (efforts: inferred.efforts, source: inferred.source);
}

/// Resolves the active effective reasoning effort and whether the current
/// session explicitly overrides the model's default effort (§3.5).
({
  String? effectiveEffort,
  String? sessionEffort,
  String? modelDefaultEffort,
  bool isSessionOverride,
})
resolveEffectiveReasoningEffort({
  required List<String> supportedEfforts,
  String? sessionEffort,
  String? modelDefaultEffort,
}) {
  final normalizedSession = normalizeAgentEffort(sessionEffort);
  final normalizedDefault = normalizeAgentEffort(modelDefaultEffort);
  final validSession =
      normalizedSession != null && supportedEfforts.contains(normalizedSession)
      ? normalizedSession
      : null;
  final validDefault =
      normalizedDefault != null && supportedEfforts.contains(normalizedDefault)
      ? normalizedDefault
      : null;
  final effective = validSession ?? validDefault;
  final isOverride = validSession != null && validSession != validDefault;
  return (
    effectiveEffort: effective,
    sessionEffort: validSession,
    modelDefaultEffort: validDefault,
    isSessionOverride: isOverride,
  );
}
