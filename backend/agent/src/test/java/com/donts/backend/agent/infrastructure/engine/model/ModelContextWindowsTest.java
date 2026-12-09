package com.donts.backend.agent.infrastructure.engine.model;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.model.ModelContextWindowPolicy;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.common.json.JsonUtils;
import com.google.genai.errors.ApiException;
import com.openai.errors.OpenAIServiceException;
import java.util.Optional;
import org.junit.jupiter.api.Test;

class ModelContextWindowsTest {
  @Test
  void validatesExplicitContextWindowTokensAndPreservesJsonCompatibility() {
    ModelExecutionOptions explicit =
        new ModelExecutionOptions("medium", 8_192, 180, "explicit", 128_000);
    assertThat(explicit.contextWindowTokens()).isEqualTo(128_000);

    String encoded = JsonUtils.toJson(explicit);
    assertThat(encoded).contains("\"contextWindowTokens\":128000");
    assertThat(JsonUtils.fromJson(encoded, ModelExecutionOptions.class)).isEqualTo(explicit);

    ModelExecutionOptions legacy =
        JsonUtils.fromJson(
            "{\"maxOutputTokens\":8192,\"requestTimeoutSeconds\":180,\"outputCapSource\":\"explicit\"}",
            ModelExecutionOptions.class);
    assertThat(legacy.contextWindowTokens()).isNull();
    assertThat(JsonUtils.toJson(legacy)).doesNotContain("contextWindowTokens");

    assertThatThrownBy(() -> new ModelExecutionOptions(null, 4_096, 180, "explicit", 8_191))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> new ModelExecutionOptions(null, 4_096, 180, "explicit", 4_000_001))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> new ModelExecutionOptions(null, 16_384, 180, "explicit", 16_384))
        .isInstanceOf(IllegalArgumentException.class);
  }

  @Test
  void resolvesWindowsFromEmbeddedCatalogWithProviderVariantAndVersionNormalization() {
    ModelExecutionOptions defaults = ModelExecutionOptions.defaults();
    assertThat(ModelContextWindowPolicy.catalogSize()).isGreaterThanOrEqualTo(400);

    // OpenAI 现役与老一代精确窗口
    assertThat(ModelContextWindows.hardWindow("gpt-6.2-astra", defaults)).isEqualTo(1_050_000);
    assertThat(ModelContextWindows.hardWindow("openai/gpt-6.2-astra:free", defaults))
        .isEqualTo(1_050_000);
    assertThat(ModelContextWindows.hardWindow("gpt-5.6-cyber", defaults)).isEqualTo(400_000);
    assertThat(ModelContextWindows.hardWindow("gpt-5.4", defaults)).isEqualTo(1_050_000);
    assertThat(ModelContextWindows.hardWindow("gpt-5.4-mini", defaults)).isEqualTo(400_000);
    assertThat(ModelContextWindows.hardWindow("gpt-5", defaults)).isEqualTo(400_000);
    assertThat(ModelContextWindows.hardWindow("gpt-4.1", defaults)).isEqualTo(1_047_576);
    assertThat(ModelContextWindows.hardWindow("o3", defaults)).isEqualTo(200_000);
    assertThat(ModelContextWindows.hardWindow("gpt-4o", defaults)).isEqualTo(128_000);

    // Anthropic（点号与连字符互通、4.5/4.6/5.x 精准区分）
    assertThat(ModelContextWindows.hardWindow("claude-sonnet-5-5", defaults)).isEqualTo(1_000_000);
    assertThat(ModelContextWindows.hardWindow("anthropic/claude-sonnet-5.5", defaults))
        .isEqualTo(1_000_000);
    assertThat(ModelContextWindows.hardWindow("claude-opus-4.6", defaults)).isEqualTo(1_000_000);
    assertThat(ModelContextWindows.hardWindow("claude-opus-4-5", defaults)).isEqualTo(200_000);
    assertThat(ModelContextWindows.hardWindow("claude-haiku-4.5", defaults)).isEqualTo(200_000);

    // Google（区分 1MiB 常规模型、Omni 与 Gemma）
    assertThat(ModelContextWindows.hardWindow("gemini-4-neon", defaults)).isEqualTo(1_048_576);
    assertThat(ModelContextWindows.hardWindow("models/gemini-4-hydrogen", defaults))
        .isEqualTo(1_048_576);
    assertThat(ModelContextWindows.hardWindow("gemini-2.5-pro", defaults)).isEqualTo(1_048_576);
    assertThat(ModelContextWindows.hardWindow("google/gemini-omni-1.2-flash", defaults))
        .isEqualTo(131_072);
    assertThat(ModelContextWindows.hardWindow("google/gemma-4-31b-it", defaults))
        .isEqualTo(262_144);

    // 国产与开源主力模型，及不同供应商/变体覆盖
    assertThat(ModelContextWindows.hardWindow("deepseek/deepseek-v4-pro", defaults))
        .isEqualTo(1_048_576);
    assertThat(ModelContextWindows.hardWindow("deepseek-v3.2", defaults)).isEqualTo(163_840);
    assertThat(ModelContextWindows.hardWindow("qwen/qwen4-max", defaults)).isEqualTo(1_000_000);
    assertThat(ModelContextWindows.hardWindow("qwen/qwen3.8-max-0902", defaults))
        .isEqualTo(1_000_000);
    assertThat(ModelContextWindows.hardWindow("qwen/qwen3.8-max-0902:batch", defaults))
        .isEqualTo(262_144);
    assertThat(ModelContextWindows.hardWindow("glm-5.4", defaults)).isEqualTo(1_000_000);
    assertThat(ModelContextWindows.hardWindow("z-ai/glm-5.4", defaults)).isEqualTo(1_048_576);
    assertThat(ModelContextWindows.hardWindow("moonshotai/kimi-k3", defaults)).isEqualTo(1_048_576);
    assertThat(ModelContextWindows.hardWindow("kimi-k2.5", defaults)).isEqualTo(262_144);
    assertThat(ModelContextWindows.hardWindow("minimax-m4", defaults)).isEqualTo(1_000_000);
    assertThat(ModelContextWindows.hardWindow("tencent/hy4", defaults)).isEqualTo(1_048_576);
    assertThat(ModelContextWindows.hardWindow("bytedance-seed/seed-2.0-lite", defaults))
        .isEqualTo(262_144);
    assertThat(ModelContextWindows.hardWindow("xiaomi/mimo-v2.6-pro", defaults))
        .isEqualTo(1_048_576);
    assertThat(ModelContextWindows.hardWindow("x-ai/grok-4.7", defaults)).isEqualTo(500_000);
    assertThat(ModelContextWindows.hardWindow("x-ai/grok-4.20-multi-agent", defaults))
        .isEqualTo(2_000_000);
  }

  @Test
  void fallsBackToFamilyRulesAnd500kDefaultWithUnifiedEightyPercentTrigger() {
    ModelExecutionOptions defaults = ModelExecutionOptions.defaults();
    int schema = 4_000;

    // 目录未收录的新版本命中模型族兜底
    assertThat(ModelContextWindows.hardWindow("gpt-6.5-future", defaults)).isEqualTo(1_050_000);
    assertThat(ModelContextWindows.hardWindow("gpt-5.4-mini-20261201", defaults))
        .isEqualTo(400_000);
    assertThat(ModelContextWindows.hardWindow("o4-mini", defaults)).isEqualTo(200_000);
    assertThat(ModelContextWindows.hardWindow("claude-sonnet-5.9-preview", defaults))
        .isEqualTo(1_000_000);
    assertThat(ModelContextWindows.hardWindow("claude-sonnet-4", defaults)).isEqualTo(200_000);
    assertThat(ModelContextWindows.hardWindow("deepseek-v4.9-exp", defaults)).isEqualTo(1_048_576);
    assertThat(ModelContextWindows.hardWindow("hy4.5-turbo", defaults)).isEqualTo(1_048_576);

    // 未知与空模型回退 500k 默认窗口
    assertThat(ModelContextWindows.hardWindow("unknown-custom-model", defaults))
        .isEqualTo(ModelContextWindows.DEFAULT_WINDOW);
    assertThat(ModelContextWindows.DEFAULT_WINDOW).isEqualTo(500_000);
    assertThat(ModelContextWindows.hardWindow(null, defaults)).isEqualTo(500_000);

    // 自动推断与显式配置统一按有效输入窗口 80% 触发（无 160k 软护栏截顶；model_default 预留输出动态按模型目录解析）
    int expectedHydrogenTrigger = (int) Math.floor((1_048_576 - 65_536 - schema) * 0.80);
    assertThat(ModelContextWindows.proactiveTrigger("gemini-4-hydrogen", defaults, schema))
        .isEqualTo(expectedHydrogenTrigger);
    int expectedClaudeTrigger = (int) Math.floor((200_000 - 64_000 - schema) * 0.80);
    assertThat(ModelContextWindows.proactiveTrigger("claude-sonnet-4", defaults, schema))
        .isEqualTo(expectedClaudeTrigger);
    int expectedDefaultTrigger = (int) Math.floor((500_000 - 16_384 - schema) * 0.80);
    assertThat(ModelContextWindows.proactiveTrigger(null, defaults, schema))
        .isEqualTo(expectedDefaultTrigger);

    // 计量表解析：分母诚实等于硬窗口，触发线按 80%，来源区分 configured / inferred / default
    ModelContextWindowPolicy.ResolvedWindow hydrogenMeter =
        ModelContextWindowPolicy.resolveForMeter("gemini-4-hydrogen", defaults);
    assertThat(hydrogenMeter.hardWindowTokens()).isEqualTo(1_048_576);
    assertThat(hydrogenMeter.meterMaxTokens()).isEqualTo(1_048_576);
    assertThat(hydrogenMeter.reservedOutputTokens()).isEqualTo(65_536);
    assertThat(hydrogenMeter.triggerTokens())
        .isEqualTo((int) Math.floor((1_048_576 - 65_536) * 0.80));
    assertThat(hydrogenMeter.windowSource()).isEqualTo(ModelContextWindowPolicy.SOURCE_INFERRED);

    ModelContextWindowPolicy.ResolvedWindow unknownMeter =
        ModelContextWindowPolicy.resolveForMeter("unknown-custom-model", defaults);
    assertThat(unknownMeter.hardWindowTokens()).isEqualTo(500_000);
    assertThat(unknownMeter.meterMaxTokens()).isEqualTo(500_000);
    assertThat(unknownMeter.triggerTokens()).isEqualTo((int) Math.floor((500_000 - 16_384) * 0.80));
    assertThat(unknownMeter.windowSource()).isEqualTo(ModelContextWindowPolicy.SOURCE_DEFAULT);

    ModelContextWindowPolicy.ResolvedWindow explicitMeter =
        ModelContextWindowPolicy.resolveForMeter(
            "gemini-4-hydrogen", new ModelExecutionOptions(null, 16_384, 180, "explicit", 200_000));
    assertThat(explicitMeter.hardWindowTokens()).isEqualTo(200_000);
    assertThat(explicitMeter.meterMaxTokens()).isEqualTo(200_000);
    assertThat(explicitMeter.triggerTokens())
        .isEqualTo((int) Math.floor((200_000 - 16_384) * 0.80));
    assertThat(explicitMeter.windowSource()).isEqualTo(ModelContextWindowPolicy.SOURCE_CONFIGURED);
  }

  @Test
  void explicitWindowAndSdkReportedWindowOverrideInference() {
    ModelExecutionOptions explicit =
        new ModelExecutionOptions(null, 8_192, 180, "explicit", 500_000);
    int schema = 2_000;
    assertThat(ModelContextWindows.hardWindow("gemini-4-neon", explicit, 100)).isEqualTo(500_000);
    int expected = (int) Math.floor((500_000 - 8_192 - schema) * 0.80);
    assertThat(ModelContextWindows.proactiveTrigger("gemini-4-neon", explicit, schema))
        .isEqualTo(expected);
    assertThat(ModelContextWindows.tailTokenBudget("gemini-4-neon", explicit, schema))
        .isEqualTo(ModelContextWindows.MAX_TAIL_TOKENS);

    ModelExecutionOptions small = new ModelExecutionOptions(null, 4_096, 180, "explicit", 32_000);
    assertThat(ModelContextWindows.tailTokenBudget("custom", small, 0))
        .isEqualTo((int) Math.floor((32_000 - 4_096) * 0.20));
    assertThat(ModelContextWindows.hardWindow("custom", ModelExecutionOptions.defaults(), 256))
        .isEqualTo(256);
  }

  @Test
  void detectsOpenAiAndGeminiContextOverflowAcrossCauseChainsWithoutMisclassifyingRateLimits() {
    OpenAIServiceException openAi413 = mock(OpenAIServiceException.class);
    when(openAi413.statusCode()).thenReturn(413);
    when(openAi413.code()).thenReturn(Optional.empty());
    assertThat(ContextOverflowDetector.isContextOverflow(new RuntimeException("wrap", openAi413)))
        .isTrue();

    OpenAIServiceException openAiCode = mock(OpenAIServiceException.class);
    when(openAiCode.statusCode()).thenReturn(400);
    when(openAiCode.code()).thenReturn(Optional.of("context_length_exceeded"));
    assertThat(ContextOverflowDetector.isContextOverflow(openAiCode)).isTrue();

    OpenAIServiceException openAi400Message = mock(OpenAIServiceException.class);
    when(openAi400Message.statusCode()).thenReturn(400);
    when(openAi400Message.code()).thenReturn(Optional.empty());
    when(openAi400Message.getMessage())
        .thenReturn("Your input exceeds the context window of this model.");
    assertThat(ContextOverflowDetector.isContextOverflow(openAi400Message)).isTrue();

    OpenAIServiceException openAi429 = mock(OpenAIServiceException.class);
    when(openAi429.statusCode()).thenReturn(429);
    when(openAi429.code()).thenReturn(Optional.of("rate_limit_exceeded"));
    when(openAi429.getMessage()).thenReturn("Rate limit reached for tokens per minute");
    assertThat(ContextOverflowDetector.isContextOverflow(openAi429)).isFalse();

    ApiException geminiOverflow =
        new ApiException(
            400,
            "INVALID_ARGUMENT",
            "The input token count (1050000) exceeds the maximum number of tokens allowed (1048576).");
    assertThat(ContextOverflowDetector.isContextOverflow(new IllegalStateException(geminiOverflow)))
        .isTrue();

    ApiException geminiOther400 =
        new ApiException(400, "INVALID_ARGUMENT", "Invalid JSON schema in function declaration");
    assertThat(ContextOverflowDetector.isContextOverflow(geminiOther400)).isFalse();

    ApiException gemini429 =
        new ApiException(429, "RESOURCE_EXHAUSTED", "Quota exceeded for token count per minute");
    assertThat(ContextOverflowDetector.isContextOverflow(gemini429)).isFalse();
  }
}
