import 'package:dontskb_client/features/agent/agent_effort_options.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('agent_effort_options vocabulary & canonicalization', () {
    test('defines canonical order, short Chinese labels, and meanings', () {
      expect(agentEffortOrder, [
        'none',
        'minimal',
        'low',
        'medium',
        'high',
        'xhigh',
        'max',
      ]);
      expect(agentEffortShortLabel(null), '自动');
      expect(agentEffortShortLabel('none'), '无');
      expect(agentEffortShortLabel('minimal'), '极低');
      expect(agentEffortShortLabel('low'), '低');
      expect(agentEffortShortLabel('medium'), '中');
      expect(agentEffortShortLabel('high'), '高');
      expect(agentEffortShortLabel('xhigh'), '极高');
      expect(agentEffortShortLabel('max'), '极限');

      expect(agentEffortMeaning(null), '由模型自动决定');
      expect(agentEffortMeaning(null, modelDefaultEffort: 'high'), '跟随默认 (高)');
      expect(agentEffortMeaning('none'), '关闭扩展思考，最快响应');
      expect(agentEffortMeaning('minimal'), '极少思考，极速响应');
      expect(agentEffortMeaning('low'), '轻量思考，响应更快');
      expect(agentEffortMeaning('medium'), '速度与深度均衡');
      expect(agentEffortMeaning('high'), '深度分析与复杂任务');
      expect(agentEffortMeaning('xhigh'), '最大推理深度与耗时');
      expect(agentEffortMeaning('max'), '最高推理上限');
    });

    test('canonicalizes and deduplicates efforts in fixed order', () {
      expect(canonicalizeAgentEfforts(['HIGH', ' low ', 'high', '', 'none']), [
        'none',
        'low',
        'high',
      ]);
      expect(isCanonicalAgentEffort('XHIGH'), isTrue);
      expect(isCanonicalAgentEffort('turbo'), isFalse);
      expect(isCanonicalAgentEffort(null), isFalse);
    });
  });

  group('resolveAgentModelEfforts mirrors ModelReasoningEffortPolicy', () {
    test('Tier 1 explicit configured efforts override inference', () {
      final res = resolveAgentModelEfforts(
        apiStyle: 'responses',
        modelName: 'my-custom-model',
        configuredSupportedEfforts: ['high', 'low'],
      );
      expect(res.efforts, ['low', 'high']);
      expect(res.source, agentEffortSourceConfigured);
    });

    test('excludes explicit non-reasoning models across providers', () {
      for (final model in [
        'gpt-4o',
        'gpt-4.1-mini',
        'gpt-5.2-chat-latest',
        'o1-mini',
        'o1-preview',
        'gemini-1.5-pro',
        'gemini-2.0-flash',
        'gemini-2.5-flash-image',
        'claude-3.5-sonnet',
        'deepseek-chat',
        'deepseek-chat-v3.1',
        'qwen3-32b-instruct',
        'nano-banana-pro',
      ]) {
        final res = resolveAgentModelEfforts(
          apiStyle: 'responses',
          modelName: model,
        );
        expect(res.efforts, isEmpty, reason: 'model $model should be excluded');
        expect(res.source, agentEffortSourceNone);
      }
    });

    test('infers OpenAI, Gemini, Claude, DeepSeek, and Qwen families', () {
      expect(
        resolveAgentModelEfforts(
          apiStyle: 'responses',
          modelName: 'openai/gpt-5-4-pro-2026-01-15:free',
        ).efforts,
        ['medium', 'high', 'xhigh'],
      );
      expect(
        resolveAgentModelEfforts(
          apiStyle: 'responses',
          modelName: 'gpt-5.4',
        ).efforts,
        ['low', 'medium', 'high', 'xhigh'],
      );
      expect(
        resolveAgentModelEfforts(
          apiStyle: 'responses',
          modelName: 'gpt-5.4-mini',
        ).efforts,
        ['low', 'medium', 'high'],
      );
      expect(
        resolveAgentModelEfforts(
          apiStyle: 'responses',
          modelName: 'o3-mini',
        ).efforts,
        ['low', 'medium', 'high'],
      );

      final gem4 = resolveAgentModelEfforts(
        apiStyle: 'gemini',
        modelName: 'gemini-4-neon',
      );
      expect(gem4.efforts, ['low', 'medium', 'high']);
      expect(gem4.source, agentEffortSourceInferred);
      expect(gem4.geminiMode, AgentGeminiThinkingMode.thinkingLevel);

      final gem3Lite = resolveAgentModelEfforts(
        apiStyle: 'gemini',
        modelName: 'gemini-3.0-flash-lite-preview',
      );
      expect(gem3Lite.efforts, ['minimal', 'low', 'medium', 'high']);
      expect(gem3Lite.geminiMode, AgentGeminiThinkingMode.thinkingLevel);

      final gem3Pro = resolveAgentModelEfforts(
        apiStyle: 'gemini',
        modelName: 'gemini-3.1-pro',
      );
      expect(gem3Pro.efforts, ['low', 'medium', 'high']);
      expect(gem3Pro.geminiMode, AgentGeminiThinkingMode.thinkingLevel);

      final gem25Flash = resolveAgentModelEfforts(
        apiStyle: 'gemini',
        modelName: 'google/gemini-2-5-flash-2026-01-01',
      );
      expect(gem25Flash.efforts, ['none', 'low', 'medium', 'high']);
      expect(gem25Flash.geminiMode, AgentGeminiThinkingMode.thinkingBudget);

      final gem25Pro = resolveAgentModelEfforts(
        apiStyle: 'gemini',
        modelName: 'gemini-2.5-pro',
      );
      expect(gem25Pro.efforts, ['low', 'medium', 'high']);
      expect(gem25Pro.geminiMode, AgentGeminiThinkingMode.thinkingBudget);

      expect(
        resolveAgentModelEfforts(
          apiStyle: 'responses',
          modelName: 'claude-sonnet-4-5',
        ).efforts,
        ['low', 'medium', 'high'],
      );
      expect(
        resolveAgentModelEfforts(
          apiStyle: 'responses',
          modelName: 'deepseek-reasoner',
        ).efforts,
        ['low', 'medium', 'high'],
      );
      expect(
        resolveAgentModelEfforts(
          apiStyle: 'responses',
          modelName: 'qwen3-max',
        ).efforts,
        ['low', 'medium', 'high'],
      );

      final unknown = resolveAgentModelEfforts(
        apiStyle: 'responses',
        modelName: 'private-proxy-v1',
      );
      expect(unknown.efforts, isEmpty);
      expect(unknown.source, agentEffortSourceNone);
    });

    test('allowedAgentEfforts respects protocol & Gemini mode bounds', () {
      expect(allowedAgentEfforts('responses', 'anything'), agentEffortOrder);
      expect(allowedAgentEfforts('gemini', 'gemini-3.1-pro'), [
        'minimal',
        'low',
        'medium',
        'high',
        'xhigh',
      ]);
      expect(allowedAgentEfforts('gemini', 'gemini-2.5-flash'), [
        'none',
        'minimal',
        'low',
        'medium',
        'high',
      ]);
      expect(allowedAgentEfforts('gemini', 'gemini-2.5-pro'), [
        'low',
        'medium',
        'high',
      ]);
      expect(allowedAgentEfforts('gemini', 'gemini-2.0-flash'), isEmpty);
    });
  });

  group('profile effective efforts & session override resolution', () {
    test('prefers server effectiveSupportedEfforts and falls back cleanly', () {
      final fromServer = resolveProfileEffectiveEfforts({
        'modelName': 'custom-model',
        'effectiveSupportedEfforts': ['high', 'low'],
        'supportedEffortsSource': 'configured',
      });
      expect(fromServer.efforts, ['low', 'high']);
      expect(fromServer.source, 'configured');

      final serverEmpty = resolveProfileEffectiveEfforts({
        'modelName': 'gpt-5.4',
        'effectiveSupportedEfforts': const <String>[],
        'supportedEffortsSource': 'none',
      });
      expect(serverEmpty.efforts, isEmpty);
      expect(serverEmpty.source, 'none');

      final fallbackInferred = resolveProfileEffectiveEfforts({
        'modelName': 'gemini-4-neon',
        'providerApiStyle': 'gemini',
      });
      expect(fallbackInferred.efforts, ['low', 'medium', 'high']);
      expect(fallbackInferred.source, 'inferred');
    });

    test('computes effective effort and amber session override flag', () {
      const supported = ['low', 'medium', 'high'];

      final followDefault = resolveEffectiveReasoningEffort(
        supportedEfforts: supported,
        sessionEffort: null,
        modelDefaultEffort: 'medium',
      );
      expect(followDefault.effectiveEffort, 'medium');
      expect(followDefault.isSessionOverride, isFalse);

      final sameAsDefault = resolveEffectiveReasoningEffort(
        supportedEfforts: supported,
        sessionEffort: 'medium',
        modelDefaultEffort: 'medium',
      );
      expect(sameAsDefault.effectiveEffort, 'medium');
      expect(sameAsDefault.isSessionOverride, isFalse);

      final overrideDiffers = resolveEffectiveReasoningEffort(
        supportedEfforts: supported,
        sessionEffort: 'high',
        modelDefaultEffort: 'medium',
      );
      expect(overrideDiffers.effectiveEffort, 'high');
      expect(overrideDiffers.isSessionOverride, isTrue);

      final overrideOverAuto = resolveEffectiveReasoningEffort(
        supportedEfforts: supported,
        sessionEffort: 'high',
        modelDefaultEffort: null,
      );
      expect(overrideOverAuto.effectiveEffort, 'high');
      expect(overrideOverAuto.isSessionOverride, isTrue);

      final pureAuto = resolveEffectiveReasoningEffort(
        supportedEfforts: supported,
        sessionEffort: null,
        modelDefaultEffort: null,
      );
      expect(pureAuto.effectiveEffort, isNull);
      expect(pureAuto.isSessionOverride, isFalse);

      final staleIncompatible = resolveEffectiveReasoningEffort(
        supportedEfforts: supported,
        sessionEffort: 'xhigh',
        modelDefaultEffort: 'medium',
      );
      expect(staleIncompatible.sessionEffort, isNull);
      expect(staleIncompatible.effectiveEffort, 'medium');
      expect(staleIncompatible.isSessionOverride, isFalse);
    });
  });
}
