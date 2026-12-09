package com.donts.backend.agent.application.model;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import org.junit.jupiter.api.Test;

class ModelOutputLimitPolicyTest {
  @Test
  void resolvesOutputLimitsFromEmbeddedCatalogWithNormalizationAndAutoCeiling() {
    assertThat(ModelOutputLimitPolicy.catalogSize()).isGreaterThanOrEqualTo(400);

    // Google Gemini 4：区分 32k（carbon/argon）与 64k（hydrogen/neon/flash-latest）
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("gemini-4-carbon")).isEqualTo(32_768);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("google/gemini-4-carbon"))
        .isEqualTo(32_768);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("gemini-4-argon")).isEqualTo(32_768);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("gemini-4-hydrogen"))
        .isEqualTo(65_536);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("models/gemini-4-hydrogen"))
        .isEqualTo(65_536);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("gemini-4-neon")).isEqualTo(65_536);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("gemini-flash-latest"))
        .isEqualTo(65_536);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("gemini-2.5-pro")).isEqualTo(65_536);

    // Anthropic：目录 128k 自动封顶 65,536；4.5 为 64,000；4.1 为 32,000
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("claude-opus-5")).isEqualTo(65_536);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("claude-sonnet-5")).isEqualTo(65_536);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("claude-sonnet-5-5"))
        .isEqualTo(65_536);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("anthropic/claude-mythos-5"))
        .isEqualTo(65_536);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("claude-opus-4-5")).isEqualTo(64_000);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("claude-sonnet-4.5"))
        .isEqualTo(64_000);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("claude-haiku-4.5")).isEqualTo(64_000);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("claude-opus-4.1")).isEqualTo(32_000);

    // OpenAI：GPT-6 / GPT-5 / o3 自动封顶 65,536；GPT-4.1 为 32,768；GPT-4o 为 16,384
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("gpt-6.2-astra")).isEqualTo(65_536);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("openai/gpt-6.2-astra:free"))
        .isEqualTo(65_536);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("gpt-5.4")).isEqualTo(65_536);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("gpt-5")).isEqualTo(65_536);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("o3")).isEqualTo(65_536);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("gpt-4.1")).isEqualTo(32_768);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("gpt-4o")).isEqualTo(16_384);

    // 国产与开源主力：目录超高上限统一封顶 65,536
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("deepseek/deepseek-v4-pro"))
        .isEqualTo(65_536);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("deepseek-v4-flash"))
        .isEqualTo(65_536);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("qwen4-max")).isEqualTo(65_536);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("minimax-m4")).isEqualTo(65_536);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("hy4")).isEqualTo(65_536);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("hy4-flash")).isEqualTo(65_536);
  }

  @Test
  void fallsBackToFamilyRulesAndConservativeDefaultWhenCatalogMisses() {
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("gpt-6.9-future")).isEqualTo(65_536);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("o4-mini-future")).isEqualTo(65_536);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("gpt-4.1-custom")).isEqualTo(32_768);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("gpt-4o-custom")).isEqualTo(16_384);

    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("claude-sonnet-4")).isEqualTo(64_000);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("claude-opus-5.9-preview"))
        .isEqualTo(64_000);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("claude-fable-6")).isEqualTo(64_000);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("claude-mythos-6")).isEqualTo(64_000);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("claude-haiku-4.9")).isEqualTo(64_000);

    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("gemini-4-carbon-future"))
        .isEqualTo(32_768);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("gemini-4-argon-future"))
        .isEqualTo(32_768);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("gemini-4.5-pro-future"))
        .isEqualTo(65_536);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("gemini-flash-custom"))
        .isEqualTo(65_536);

    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("deepseek-v5-exp")).isEqualTo(65_536);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("deepseek-v3.2-custom"))
        .isEqualTo(32_768);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("deepseek-legacy-chat"))
        .isEqualTo(16_384);

    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("qwen4.5-future")).isEqualTo(65_536);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("qwen3.9-custom")).isEqualTo(65_536);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("qwen3-custom")).isEqualTo(32_768);

    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("minimax-m4.5")).isEqualTo(65_536);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("minimax-m2-custom"))
        .isEqualTo(32_768);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("hy4.5-turbo")).isEqualTo(65_536);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("hunyuan-4-custom")).isEqualTo(65_536);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("glm-6-preview")).isEqualTo(65_536);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("glm-4.7-custom")).isEqualTo(32_768);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("kimi-k3.5")).isEqualTo(65_536);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("kimi-k2-custom")).isEqualTo(32_768);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("grok-4.9-future")).isEqualTo(65_536);

    // 未知或空白模型保持保守兜底 16,384
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("unknown-custom-model"))
        .isEqualTo(ModelOutputLimitPolicy.DEFAULT_FALLBACK_OUTPUT_TOKENS);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens("   "))
        .isEqualTo(ModelOutputLimitPolicy.DEFAULT_FALLBACK_OUTPUT_TOKENS);
    assertThat(ModelOutputLimitPolicy.defaultMaxOutputTokens(null))
        .isEqualTo(ModelOutputLimitPolicy.DEFAULT_FALLBACK_OUTPUT_TOKENS);
  }

  @Test
  void preservesExplicitCapsAboveCeilingAndClampsAutoDefaultToSmallExplicitContextWindow() {
    // 1. explicit 超出自动上限（128,000 > 65,536）必须原样保留
    ModelExecutionOptions explicitHigh =
        new ModelExecutionOptions("high", 128_000, 180, "explicit", 1_000_000);
    assertThat(ModelOutputLimitPolicy.resolveMaxOutputTokens("gpt-5.4", explicitHigh))
        .isEqualTo(128_000);
    assertThat(ModelOutputLimitPolicy.resolveEffectiveOptions("gpt-5.4", explicitHigh))
        .isSameAs(explicitHigh);

    // 2. explicit 低于自动上限也必须原样保留
    ModelExecutionOptions explicitLow = new ModelExecutionOptions(null, 8_192, 180, "explicit");
    assertThat(ModelOutputLimitPolicy.resolveMaxOutputTokens("gemini-4-hydrogen", explicitLow))
        .isEqualTo(8_192);
    assertThat(ModelOutputLimitPolicy.resolveEffectiveOptions("gemini-4-hydrogen", explicitLow))
        .isSameAs(explicitLow);

    // 3. 历史持久化的 model_default(16384) 在解析时动态升级并保留 outputCapSource=model_default
    ModelExecutionOptions legacyDefault = ModelExecutionOptions.defaults();
    ModelExecutionOptions upgraded =
        ModelOutputLimitPolicy.resolveEffectiveOptions("gemini-4-hydrogen", legacyDefault);
    assertThat(upgraded.maxOutputTokens()).isEqualTo(65_536);
    assertThat(upgraded.outputCapSource()).isEqualTo("model_default");
    assertThat(upgraded.requestTimeoutSeconds()).isEqualTo(180);

    // 4. model_default 配合较小显式 contextWindowTokens 时按窗口一半夹紧（至少 1024）
    ModelExecutionOptions smallWindow =
        new ModelExecutionOptions("medium", 4_096, 180, "model_default", 32_000);
    assertThat(ModelOutputLimitPolicy.resolveMaxOutputTokens("gpt-5.4", smallWindow))
        .isEqualTo(16_000);
    ModelExecutionOptions effectiveSmall =
        ModelOutputLimitPolicy.resolveEffectiveOptions("gpt-5.4", smallWindow);
    assertThat(effectiveSmall.maxOutputTokens()).isEqualTo(16_000);
    assertThat(effectiveSmall.outputCapSource()).isEqualTo("model_default");
    assertThat(effectiveSmall.contextWindowTokens()).isEqualTo(32_000);

    ModelExecutionOptions minWindow =
        new ModelExecutionOptions(null, 4_096, 180, "model_default", 8_192);
    assertThat(ModelOutputLimitPolicy.resolveMaxOutputTokens("gpt-5.4", minWindow))
        .isEqualTo(4_096);

    // 5. null 选项安全返回 null / 默认上限
    assertThat(ModelOutputLimitPolicy.resolveEffectiveOptions("gpt-5.4", null)).isNull();
    assertThat(ModelOutputLimitPolicy.resolveMaxOutputTokens("gpt-5.4", null)).isEqualTo(65_536);
  }
}
