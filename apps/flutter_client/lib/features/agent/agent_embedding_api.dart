import 'package:flutter/foundation.dart';

import '../../data/api_client.dart';
import '../../ui/core/kb_formatters.dart';
import '../../ui/core/kb_status.dart';
import 'agent_protocol.dart';

const agentEmbeddingSettingsPath = '/api/v1/agent/embedding-settings';
const agentEmbeddingSettingsTestPath = '/api/v1/agent/embedding-settings/test';

/// Background vector indexing status for semantic memory retrieval
/// (`AgentEmbeddingIndexStatus`).
@immutable
class AgentEmbeddingIndexStatus {
  const AgentEmbeddingIndexStatus({
    required this.state,
    required this.indexedMemories,
    required this.totalMemories,
    required this.indexedEpisodes,
    required this.totalEpisodes,
    this.activeDimensions,
    this.lastErrorCode,
  });

  static const disabled = AgentEmbeddingIndexStatus(
    state: 'disabled',
    indexedMemories: 0,
    totalMemories: 0,
    indexedEpisodes: 0,
    totalEpisodes: 0,
  );

  final String state;
  final int indexedMemories;
  final int totalMemories;
  final int indexedEpisodes;
  final int totalEpisodes;
  final int? activeDimensions;
  final String? lastErrorCode;

  String get progressLabel =>
      '记忆 $indexedMemories/$totalMemories · 历史任务 $indexedEpisodes/$totalEpisodes';

  factory AgentEmbeddingIndexStatus.fromJson(Object? raw) {
    if (raw is! Map) {
      throw const FormatException('语义检索索引状态响应无效。');
    }
    final map = agentMap(raw);
    final state = kbNonEmptyString(map['state']);
    final indexedMemories = _parseNonNegativeInt(map['indexedMemories']);
    final totalMemories = _parseNonNegativeInt(map['totalMemories']);
    final indexedEpisodes = _parseNonNegativeInt(map['indexedEpisodes']);
    final totalEpisodes = _parseNonNegativeInt(map['totalEpisodes']);
    if (state == null ||
        indexedMemories == null ||
        totalMemories == null ||
        indexedEpisodes == null ||
        totalEpisodes == null) {
      throw const FormatException('语义检索索引状态字段缺失。');
    }
    return AgentEmbeddingIndexStatus(
      state: state,
      indexedMemories: indexedMemories,
      totalMemories: totalMemories,
      indexedEpisodes: indexedEpisodes,
      totalEpisodes: totalEpisodes,
      activeDimensions: _parseOptionalInt(map['activeDimensions']),
      lastErrorCode: kbNonEmptyString(map['lastErrorCode']),
    );
  }
}

/// Account-level semantic retrieval embedding settings view
/// (`AgentEmbeddingSettingsView`).
@immutable
class AgentEmbeddingSettingsView {
  const AgentEmbeddingSettingsView({
    required this.enabled,
    required this.providerAvailable,
    required this.revision,
    required this.status,
    this.providerId,
    this.providerName,
    this.providerApiStyle,
    this.modelName,
    this.dimensions,
  });

  final bool enabled;
  final String? providerId;
  final String? providerName;
  final String? providerApiStyle;
  final bool providerAvailable;
  final String? modelName;
  final int? dimensions;
  final int revision;
  final AgentEmbeddingIndexStatus status;

  /// Non-null only when semantic retrieval is enabled and its provider is active.
  String? get activeProviderId =>
      enabled && providerAvailable ? providerId : null;

  factory AgentEmbeddingSettingsView.fromJson(Object? raw) {
    if (raw is! Map) {
      throw const FormatException('语义检索配置响应无效。');
    }
    final map = agentMap(raw);
    final enabled = map['enabled'];
    final providerAvailable = map['providerAvailable'];
    final revision = _parseOptionalInt(map['revision']);
    if (enabled is! bool ||
        providerAvailable is! bool ||
        revision == null ||
        revision < 1) {
      throw const FormatException('语义检索配置字段无效。');
    }
    return AgentEmbeddingSettingsView(
      enabled: enabled,
      providerId: kbNonEmptyString(map['providerId']),
      providerName: kbNonEmptyString(map['providerName']),
      providerApiStyle: kbNonEmptyString(map['providerApiStyle']),
      providerAvailable: providerAvailable,
      modelName: kbNonEmptyString(map['modelName']),
      dimensions: _parseOptionalInt(map['dimensions']),
      revision: revision,
      status: AgentEmbeddingIndexStatus.fromJson(map['status']),
    );
  }
}

/// Idempotent optimistic-lock mutation payload for
/// `PUT /api/v1/agent/embedding-settings` (`AgentEmbeddingSettingsMutation`).
@immutable
class AgentEmbeddingSettingsMutation {
  const AgentEmbeddingSettingsMutation({
    required this.operationId,
    required this.baseRevision,
    required this.enabled,
    this.providerId,
    this.modelName,
    this.dimensions,
  });

  final String operationId;
  final int baseRevision;
  final bool enabled;
  final String? providerId;
  final String? modelName;
  final int? dimensions;

  Map<String, Object?> toJson() => <String, Object?>{
    'operationId': operationId,
    'baseRevision': baseRevision,
    'enabled': enabled,
    'providerId': providerId,
    'modelName': modelName,
    'dimensions': dimensions,
  };
}

/// Connectivity probe request payload for
/// `POST /api/v1/agent/embedding-settings/test` (`AgentEmbeddingTestRequest`).
@immutable
class AgentEmbeddingTestRequest {
  const AgentEmbeddingTestRequest({
    required this.providerId,
    required this.modelName,
    this.dimensions,
  });

  final String providerId;
  final String modelName;
  final int? dimensions;

  Map<String, Object?> toJson() => <String, Object?>{
    'providerId': providerId,
    'modelName': modelName,
    'dimensions': dimensions,
  };
}

/// Connectivity probe result (`AgentEmbeddingTestResponse`).
@immutable
class AgentEmbeddingTestResponse {
  const AgentEmbeddingTestResponse({
    required this.ok,
    required this.latencyMs,
    this.dimensions,
    this.errorCode,
  });

  final bool ok;
  final int? dimensions;
  final int latencyMs;
  final String? errorCode;

  factory AgentEmbeddingTestResponse.fromJson(Object? raw) {
    if (raw is! Map) {
      throw const FormatException('连接测试响应无效。');
    }
    final map = agentMap(raw);
    final ok = map['ok'];
    final latencyMs = _parseNonNegativeInt(map['latencyMs']);
    if (ok is! bool || latencyMs == null) {
      throw const FormatException('连接测试字段无效。');
    }
    return AgentEmbeddingTestResponse(
      ok: ok,
      dimensions: _parseOptionalInt(map['dimensions']),
      latencyMs: latencyMs,
      errorCode: kbNonEmptyString(map['errorCode']),
    );
  }
}

/// Typed client helpers for account-level embedding settings endpoints.
extension AgentEmbeddingApiClient on ApiClient {
  Future<AgentEmbeddingSettingsView> getEmbeddingSettings() async =>
      AgentEmbeddingSettingsView.fromJson(
        await get(agentEmbeddingSettingsPath),
      );

  Future<AgentEmbeddingSettingsView> updateEmbeddingSettings(
    AgentEmbeddingSettingsMutation mutation,
  ) async => AgentEmbeddingSettingsView.fromJson(
    await put(agentEmbeddingSettingsPath, data: mutation.toJson()),
  );

  Future<AgentEmbeddingTestResponse> testEmbeddingSettings(
    AgentEmbeddingTestRequest request,
  ) async => AgentEmbeddingTestResponse.fromJson(
    await post(agentEmbeddingSettingsTestPath, data: request.toJson()),
  );
}

String agentEmbeddingStateLabel(String state) => switch (state) {
  'ready' => '已就绪',
  'indexing' => '索引中',
  'provider_unavailable' => '服务商不可用',
  'error' => '索引受阻',
  _ => '未启用',
};

KbStatusTone agentEmbeddingStateTone(String state) => switch (state) {
  'ready' => KbStatusTone.success,
  'indexing' => KbStatusTone.primary,
  'provider_unavailable' => KbStatusTone.warning,
  'error' => KbStatusTone.danger,
  _ => KbStatusTone.neutral,
};

String agentEmbeddingModelHint(String? apiStyle) => apiStyle == 'gemini'
    ? 'gemini-embedding-001'
    : 'openai/text-embedding-3-small';

String agentEmbeddingProviderStyleLabel(String? apiStyle) =>
    apiStyle == 'gemini' ? 'Google Gemini' : 'OpenAI Responses';

String agentEmbeddingErrorMessage(String? errorCode) => switch (errorCode) {
  'auth_failed' => '服务商鉴权失败，请检查所选服务商的 API Key。',
  'rate_limited' => '服务商请求过于频繁，请稍后重试。',
  'invalid_request' => '模型名称或输出维度被服务商拒绝，请核对后重试。',
  'upstream_error' => '服务商上游服务暂时异常，请稍后重试。',
  'timeout' => '连接服务商超时，请检查网络或出站代理设置。',
  'endpoint_unreachable' => '无法连接服务商地址，请检查网络与服务商配置。',
  'invalid_endpoint' => '所选服务商地址不符合安全策略，无法发起连接。',
  'invalid_response' => '服务商返回了无效的向量响应，请确认所选模型支持向量化。',
  'proxy_unavailable' => '所选服务商启用了出站代理，请先在「连接与授权」启用出站代理。',
  final code? => '连接测试未通过（$code），请检查服务商与模型配置。',
  null => '连接测试未通过，请检查服务商与模型配置。',
};

const agentEmbeddingMinDimensions = 64;
const agentEmbeddingMaxDimensions = 4000;
const agentEmbeddingMaxModelLength = 200;

({int? value, String? error}) parseAgentEmbeddingDimensions(String raw) {
  final text = raw.trim();
  if (text.isEmpty) return (value: null, error: null);
  final parsed = int.tryParse(text);
  if (parsed == null ||
      parsed < agentEmbeddingMinDimensions ||
      parsed > agentEmbeddingMaxDimensions) {
    return (
      value: null,
      error:
          '输出维度须留空或填写 '
          '$agentEmbeddingMinDimensions–$agentEmbeddingMaxDimensions 的整数。',
    );
  }
  return (value: parsed, error: null);
}

String? validateAgentEmbeddingModelName(String raw, {required bool required}) {
  final modelName = raw.trim();
  if (modelName.isEmpty) {
    return required ? '请填写向量模型名称。' : null;
  }
  if (modelName.runes.length > agentEmbeddingMaxModelLength) {
    return '向量模型名称最多 $agentEmbeddingMaxModelLength 个字符。';
  }
  return null;
}

String agentEmbeddingSummary(
  AgentEmbeddingSettingsView embedding, {
  bool includeProgress = true,
}) {
  if (!embedding.enabled) {
    return '未启用 · 当前使用关键词检索历史任务与超额记忆。';
  }
  if (embedding.status.state == 'provider_unavailable' ||
      !embedding.providerAvailable) {
    return '所选服务商不可用 · 已自动回退关键词检索，请重新选择服务商或关闭语义检索。';
  }
  return <String>[
    if (embedding.providerName != null) embedding.providerName!,
    if (embedding.modelName != null) embedding.modelName!,
    if (includeProgress) embedding.status.progressLabel,
    if (!includeProgress && embedding.status.activeDimensions != null)
      '${embedding.status.activeDimensions} 维',
    if (includeProgress &&
        embedding.status.state == 'error' &&
        embedding.status.lastErrorCode != null)
      agentEmbeddingErrorMessage(embedding.status.lastErrorCode),
  ].join(' · ');
}

int? _parseNonNegativeInt(Object? value) {
  if (value is! num) return null;
  final parsed = value.toInt();
  return parsed >= 0 ? parsed : null;
}

int? _parseOptionalInt(Object? value) {
  if (value == null) return null;
  return value is num ? value.toInt() : null;
}
