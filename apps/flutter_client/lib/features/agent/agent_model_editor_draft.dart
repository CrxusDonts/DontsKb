import 'package:uuid/uuid.dart';

enum AgentModelVisionOption {
  unknown('未知', null),
  supported('支持', true),
  unsupported('不支持', false);

  const AgentModelVisionOption(this.label, this.value);

  final String label;
  final bool? value;
}

({Map<String, Object?>? body, String? error}) buildAgentModelProfileDraft({
  required String name,
  required String modelName,
  required String outputText,
  required String contextWindowText,
  required String timeoutText,
  required bool isGemini,
  required bool thinkingSupported,
  required List<String> sanitizedCustomEfforts,
  required List<String> effectiveEfforts,
  required String? defaultEffort,
  required bool summary,
  required bool enabled,
  required AgentModelVisionOption vision,
  required Object? baseRevision,
  required Object? providerId,
}) {
  final output = int.tryParse(outputText);
  final contextWindow = int.tryParse(contextWindowText);
  final timeout = int.tryParse(timeoutText);
  final submittedSupported = thinkingSupported
      ? sanitizedCustomEfforts
      : const <String>[];
  final effectiveSupported = thinkingSupported
      ? effectiveEfforts
      : const <String>[];
  final submittedEffort = thinkingSupported ? defaultEffort : null;
  final submittedSummary = thinkingSupported ? summary : false;

  String? problem;
  if (name.isEmpty || modelName.isEmpty) {
    problem = '请填写配置名称和模型标识。';
  } else if (isGemini &&
      (!RegExp(r'^[A-Za-z0-9_-][A-Za-z0-9._-]*$').hasMatch(modelName) ||
          modelName.contains('..'))) {
    problem = '请填写模型标识，例如 gemini-flash-latest。';
  } else if (submittedEffort != null &&
      !effectiveSupported.contains(submittedEffort)) {
    problem = '默认思考强度须命中当前生效的支持档位。';
  } else if ((outputText.isNotEmpty &&
          (output == null || output < 1 || output > 2147483647)) ||
      timeout == null ||
      timeout < 30 ||
      timeout > 600) {
    problem = '最大输出 token 须为正整数，请求超时须为 30–600 秒。';
  } else if (contextWindowText.isNotEmpty &&
      (contextWindow == null ||
          contextWindow < 8192 ||
          contextWindow > 4000000)) {
    problem = '上下文窗口须为 8192–4000000 的整数。';
  } else if (contextWindow != null && contextWindow <= (output ?? 16384)) {
    problem = '上下文窗口须大于最大输出 token（当前有效值 ${output ?? 16384}）。';
  }
  if (problem != null) {
    return (body: null, error: problem);
  }
  return (
    body: {
      'operationId': const Uuid().v4(),
      'baseRevision': baseRevision,
      'name': name,
      'providerId': providerId,
      'modelName': modelName,
      'enabled': enabled,
      'reasoningSummary': submittedSummary,
      'reasoningEffort': submittedEffort,
      'maxOutputTokens': output,
      'contextWindowTokens': contextWindow,
      'requestTimeoutSeconds': timeout,
      'supportedEfforts': submittedSupported,
      'supportsVision': vision.value,
    },
    error: null,
  );
}
